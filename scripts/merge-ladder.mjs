#!/usr/bin/env node
/**
 * 合并阶梯：按顺序逐个合入 open PR，并**在每一步之后跑门禁**。
 *
 * 为什么需要它（2026-12-08）：
 *   `merge-rehearsal.mjs` 回答的是「能不能自动合」（git merge 退出码），
 *   CI 回答的是「每个 PR 相对**它自己的旧基线**绿不绿」。
 *   **没有任何东西回答「按这个顺序合，中间第 k 步主线还绿吗」。**
 *
 *   2026-12-07 的实测证明了这不是空想：13 个 PR 各自 CI 全绿、git 说 clean，
 *   但合到一起冒出一组「只有合并后才存在」的失败
 *   （`chain-badge-view.spec.ts` 把 wallet store 换成桩，#104 却新增了对 `config` 的具名导入）。
 *   那次是**终点**被发现有问题，花了整天才捞回来；中间态从没验过。
 *   而中间态恰恰是将来真的「一次合一个」时要面对的东西：
 *   你不能要求 review 的人「一口气合完 14 个才允许跑测试」。
 *
 * 它和 rehearsal 的分工：
 *   rehearsal = 冲突地图（会不会撞、撞哪几个文件）
 *   ladder    = 阶梯健康度（每爬一级，主线是否仍绿）
 *
 * 用法：
 *   node scripts/merge-ladder.mjs --fast                    # 自动取 open PR，按 PR 号升序
 *   node scripts/merge-ladder.mjs --fast --branches a b c   # 指定顺序（顺序即阶梯）
 *   node scripts/merge-ladder.mjs --full                    # 加上 build + 全量 vitest（慢，约 14×70s）
 *   node scripts/merge-ladder.mjs --until 106 --fast        # 只爬到某个 PR 号
 *   node scripts/merge-ladder.mjs --json
 *
 * 阶梯语义（与 playbook §四一致）：
 *   - 代码冲突 → 该级记 CONFLICT 并 abort，阶梯**停在原地**（后面继续基于不含它的状态爬）。
 *   - 仅文档冲突 → 按主线版本（--ours）解决并继续，标记 DOCS_RESOLVED。
 *     ⚠️ 这会让该 PR 的文档增量（路线图表行 / 对等清单打勾）**在中途态里消失**，
 *     所以 roadmap / parity 两个门禁在「本级含 DOCS_RESOLVED」时失败**不算真断**——
 *     结果里会标 docSensitive，报告里必须分开读。这是刻意选择：
 *     与其为了文档冲突每个 PR 都手工三方合并（一小时只能做一次），
 *     不如让代码门禁做真信号、文档留到收尾一次性重算（playbook 已如此规定）。
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// ⚠️ 下面三个纯函数与 #111 里的 scripts/merge-rehearsal.mjs 重复。
// 刻意如此：那个文件还挂在未合入的 PR 上，本脚本若 import 它，
// 就等于让本 PR 依赖一个随时可能被改写/否决的分支。#111 合入后应改为 import，
// 否则两份 parseConflicts 会各自漂移。已在 PR 描述里登记这条待办。
export function parseConflicts(output) {
  const files = new Set()
  for (const line of output.split('\n')) {
    const m = /^CONFLICT \([^)]+\): (?:Merge|Add\/add) conflict in (.+)$/.exec(line.trim())
    if (m) files.add(m[1].trim())
  }
  return [...files].sort()
}

export function classifyConflicts(files) {
  // package.json 算「代码」：它的冲突是 script 条目互斥，不是「两边都追加一行表格」。
  const isDoc = (f) => f !== 'package.json' && (/\.(md|txt)$/i.test(f) || f.startsWith('docs/'))
  return { docs: files.filter(isDoc), code: files.filter((f) => !isDoc(f)) }
}

export function isAlreadyMerged(counts) {
  const [ahead, behind] = counts.split(/\s+/).map(Number)
  return ahead === 0 && behind === 0
}

const BASE = 'explorer-v2'

/**
 * 门禁清单。
 *
 * docSensitive 的含义：这条门禁读的是 docs/ 里的清单文件，而阶梯在中途会把文档增量
 * 按主线版本丢弃（见文件头）。所以它的失败在 DOCS_RESOLVED 那一级不构成「代码坏了」的证据。
 */
export const GATES = {
  fast: [
    { id: 'roadmap', cmd: ['node', 'scripts/check-feature-roadmap.ts'], docSensitive: true },
    { id: 'parity', cmd: ['node', 'scripts/v1-parity-check.mjs'], docSensitive: true },
    { id: 'surface', cmd: ['node', 'scripts/v2-surface-check.mjs'], docSensitive: false },
  ],
  full: [
    { id: 'roadmap', cmd: ['node', 'scripts/check-feature-roadmap.ts'], docSensitive: true },
    { id: 'parity', cmd: ['node', 'scripts/v1-parity-check.mjs'], docSensitive: true },
    { id: 'surface', cmd: ['node', 'scripts/v2-surface-check.mjs'], docSensitive: false },
    { id: 'build', cmd: ['npm', 'run', 'build'], docSensitive: false },
    { id: 'vitest', cmd: ['npx', 'vitest', 'run', '--reporter=dot'], docSensitive: false },
  ],
}

/** 纯函数：解析 `--branches a b c` 后面的分支名，忽略后续 `--flag`。 */
export function parseBranchArgs(argv) {
  const i = argv.indexOf('--branches')
  if (i < 0) return []
  const out = []
  for (const a of argv.slice(i + 1)) {
    if (a.startsWith('--')) break
    out.push(a)
  }
  return out
}

/** 纯函数：从 `#106 feat/1129-daily` / `106` / `feat/x` 里抽出 PR 号，抽不到返回 Infinity。 */
export function prNumberOf(label) {
  const m = /(?:^#|\b)(\d{2,4})\b/.exec(label)
  return m ? Number(m[1]) : Infinity
}

/**
 * 纯函数：决定某一步的「真实健康度」。
 *
 * 这是整个脚本唯一需要判断力的地方，所以单独抽出来单测：
 *   - 合并本身没成（CONFLICT）→ 断，但断在「合不进去」，不是「合进去坏了」。
 *   - 门禁失败：docSensitive 的门禁在 DOCS_RESOLVED 级上失败 → 记为 'doc-artifact'，
 *     因为那是阶梯自己丢文档造成的，line 上跑一遍重算就没了。
 *   - 其余失败 → 'broken'，这才是真信号。
 */
export function judgeStep({ mergeStatus, gates }) {
  if (mergeStatus === 'CONFLICT' || mergeStatus === 'MISSING') {
    return { verdict: 'blocked', reasons: [mergeStatus] }
  }
  const reasons = []
  let docArtifacts = 0
  for (const g of gates) {
    if (g.ok) continue
    if (g.docSensitive && mergeStatus === 'DOCS_RESOLVED') docArtifacts++
    else reasons.push(g.id)
  }
  if (reasons.length > 0) return { verdict: 'broken', reasons }
  if (docArtifacts > 0) return { verdict: 'doc-artifact', reasons: [`${docArtifacts} 条文档门禁`] }
  return { verdict: 'green', reasons: [] }
}

/** 纯函数：把整条阶梯压成一句结论 + 首个真断点。 */
export function summarizeLadder(steps) {
  const first = (v) => steps.find((s) => s.judgement.verdict === v)
  return {
    total: steps.length,
    green: steps.filter((s) => s.judgement.verdict === 'green').length,
    docArtifact: steps.filter((s) => s.judgement.verdict === 'doc-artifact').length,
    broken: steps.filter((s) => s.judgement.verdict === 'broken').length,
    blocked: steps.filter((s) => s.judgement.verdict === 'blocked').length,
    firstBroken: first('broken')?.label ?? null,
    firstBlocked: first('blocked')?.label ?? null,
  }
}

const MARK = { green: '✅', 'doc-artifact': '📄', broken: '❌', blocked: '⛔' }

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function gitOrNull(args, cwd) {
  try {
    return git(args, cwd)
  } catch {
    return null
  }
}

async function listOpenPrBranches() {
  const url = 'https://api.github.com/repos/hmisty/jouleverse-explorer-v2/pulls?state=open&per_page=100'
  const res = await fetch(url, { headers: { accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`)
  const prs = await res.json()
  return prs
    .filter((p) => p.base?.ref === BASE)
    .sort((a, b) => a.number - b.number) // 旧 PR 先合：越早的分支基线越旧，越该先落地
    .map((p) => ({ label: `#${p.number} ${p.head.ref}`, branch: p.head.ref }))
}

function runGate(gate, cwd) {
  const r = spawnSync(gate.cmd[0], gate.cmd.slice(1), {
    cwd,
    encoding: 'utf8',
    timeout: 15 * 60 * 1000,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  return { id: gate.id, ok: r.status === 0, docSensitive: gate.docSensitive, tail: out.trim().split('\n').slice(-4).join('\n') }
}

async function main() {
  const argv = process.argv.slice(2)
  const asJson = argv.includes('--json')
  const useFull = argv.includes('--full')
  const uIdx = argv.indexOf('--until')
  const until = uIdx >= 0 ? Number(argv[uIdx + 1]) : Infinity

  let items = parseBranchArgs(argv).map((b) => ({ label: b, branch: b }))
  if (items.length === 0) items = await listOpenPrBranches()
  if (until !== Infinity) items = items.filter((it) => prNumberOf(it.label) <= until)

  const gates = useFull ? GATES.full : GATES.fast
  const wt = mkdtempSync(join(tmpdir(), 'jv2-ladder-'))
  const steps = []
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    gitOrNull(['worktree', 'remove', '--force', wt], process.cwd())
    rmSync(wt, { recursive: true, force: true })
  }
  process.on('exit', cleanup)
  process.on('SIGINT', () => {
    cleanup()
    process.exit(130)
  })

  try {
    git(['worktree', 'add', '--detach', wt, BASE], process.cwd())

    for (const it of items) {
      const ref = `origin/${it.branch}`
      if (!gitOrNull(['rev-parse', '--verify', ref], wt)) {
        steps.push({ label: it.label, mergeStatus: 'MISSING', gates: [], judgement: judgeStep({ mergeStatus: 'MISSING', gates: [] }) })
        continue
      }
      if (isAlreadyMerged(git(['rev-list', '--left-right', '--count', `${BASE}...${ref}`], wt).trim())) {
        steps.push({ label: it.label, mergeStatus: 'ALREADY', gates: [], judgement: { verdict: 'green', reasons: ['已合入'] } })
        continue
      }

      let mergeStatus = 'OK'
      let conflicts = []
      try {
        git(['merge', '--no-ff', '-m', `ladder: ${it.branch}`, ref], wt)
      } catch (e) {
        const files = parseConflicts(`${e.stdout ?? ''}${e.stderr ?? ''}`)
        const { docs, code } = classifyConflicts(files)
        if (code.length > 0) {
          mergeStatus = 'CONFLICT'
          conflicts = code
          gitOrNull(['merge', '--abort'], wt)
        } else {
          mergeStatus = 'DOCS_RESOLVED'
          conflicts = docs
          for (const f of docs) {
            gitOrNull(['checkout', '--ours', '--', f], wt)
            gitOrNull(['add', '--', f], wt)
          }
          gitOrNull(['-c', 'core.editor=true', 'commit', '--no-edit'], wt)
        }
      }

      // 合并没成的时候跑门禁没有意义（状态里根本没有这个 PR），跳过省时间。
      const gateResults = mergeStatus === 'CONFLICT' ? [] : gates.map((g) => runGate(g, wt))
      steps.push({
        label: it.label,
        mergeStatus,
        conflicts,
        gates: gateResults,
        judgement: judgeStep({ mergeStatus, gates: gateResults }),
      })
    }
  } finally {
    cleanup()
  }

  const summary = summarizeLadder(steps)
  if (asJson) {
    console.log(JSON.stringify({ base: BASE, gates: gates.map((g) => g.id), summary, steps }, null, 2))
    process.exitCode = summary.broken > 0 || summary.blocked > 0 ? 2 : 0
    return
  }

  console.log(`合并阶梯 · 基于 ${BASE} · 门禁 ${gates.map((g) => g.id).join(' / ')}\n`)
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    console.log(`${MARK[s.judgement.verdict] ?? '?'} 第 ${i + 1} 级  ${s.label}  [${s.mergeStatus}]`)
    for (const c of s.conflicts) console.log(`      ↳ 冲突 ${c}`)
    for (const g of s.gates) if (!g.ok) console.log(`      ↳ 门禁红：${g.id}${g.docSensitive ? '（读 docs，中途态可失真）' : ''}`)
    if (s.judgement.verdict === 'broken') console.log(`      ↳ 真断点：${s.judgement.reasons.join(', ')}`)
  }
  console.log(
    `\n合计 ${summary.total} 级：${summary.green} 绿 / ${summary.docArtifact} 仅文档失真 / ${summary.broken} 真断 / ${summary.blocked} 卡住`,
  )
  if (summary.firstBroken) console.log(`⚠️ 首个真断点：${summary.firstBroken}`)
  if (summary.firstBlocked) console.log(`⛔ 首个合不进去的：${summary.firstBlocked}`)
  process.exitCode = summary.broken > 0 || summary.blocked > 0 ? 2 : 0
}

if (process.argv[1]?.endsWith('merge-ladder.mjs')) {
  main().catch((e) => {
    console.error(`❌ ${e.message}`)
    process.exit(1)
  })
}

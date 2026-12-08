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
 *
 * needs-ack（2026-12-08 加）：
 *   surface 门禁会因「高风险变更待确认」而红（地址/标题被改），
 *   它**无法**区分「回退」和「有意修改」。实测 #110 就是后者
 *   （#101 把核心资产 jti 从 v1 地址改到 v2 地址，12-07 已链上核实）。
 *   把这种情况叫「真断点」是假信号——所以就直说「需要人看一眼 tail」，
 *   不假装脚本能替人做这个判断。这与本项目一贯的判据：宁报待确认，不报假绿。
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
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
/**
 * 会读 docs/ 清单做断言的 spec。
 *
 * 为什么必须单独拆出来（2026-12-08 实测踩到）：
 *   `--full` 档首轮跑出「9 级真断」，全是 vitest 红。查下去，红的是
 *   `feature-roadmap.spec.ts` / `roadmap-check.spec.ts` / `roadmap-status.spec.ts`
 *   / `test-baseline-gate.spec.ts` —— 它们 readFileSync 路线图，断言「视图全登记」。
 *   而阶梯在文档冲突时按主线版本丢弃增量，于是路线图暂时缺行 → 这些 spec 必红。
 *
 *   **这是 doc-artifact，不是代码坏了。** 但 vitest 是整包跑的，一个红点混在
 *   642 条绿里，脚本无法分辨「哪条为什么红」，只能整包判红 —— 于是假警报 9 次。
 *
 *   拆成两个门禁后语义就干净了：
 *     vitest     = 排除这四个 spec（纯代码）→ 红就是真断
 *     vitestDocs = 只跑这四个 spec          → docSensitive，中途态红只算失真
 */
export const DOC_SPECS = [
  'tests/feature-roadmap.spec.ts',
  'tests/roadmap-check.spec.ts',
  'tests/roadmap-status.spec.ts',
  'tests/test-baseline-gate.spec.ts',
]

export const GATES = {
  fast: [
    { id: 'roadmap', cmd: ['node', 'scripts/check-feature-roadmap.ts'], docSensitive: true },
    { id: 'parity', cmd: ['node', 'scripts/v1-parity-check.mjs'], docSensitive: true, needs: 'scripts/v1-parity-check.mjs' },
    { id: 'surface', cmd: ['node', 'scripts/v2-surface-check.mjs'], docSensitive: false, ackSensitive: true, needs: 'scripts/v2-surface-check.mjs' },
  ],
  full: [
    { id: 'roadmap', cmd: ['node', 'scripts/check-feature-roadmap.ts'], docSensitive: true },
    { id: 'parity', cmd: ['node', 'scripts/v1-parity-check.mjs'], docSensitive: true, needs: 'scripts/v1-parity-check.mjs' },
    { id: 'surface', cmd: ['node', 'scripts/v2-surface-check.mjs'], docSensitive: false, ackSensitive: true, needs: 'scripts/v2-surface-check.mjs' },
    { id: 'build', cmd: ['npm', 'run', 'build'], docSensitive: false },
    {
      // --exclude 会**替换** vitest 的默认排除表，所以 node_modules/dist 必须显式写回，
      // 否则会去扫依赖目录（表现为极慢或直接报错）。
      id: 'vitest',
      cmd: [
        'npx', 'vitest', 'run', '--reporter=dot',
        '--exclude', '**/node_modules/**', '--exclude', '**/dist/**',
        ...DOC_SPECS.flatMap((f) => ['--exclude', f]),
      ],
      docSensitive: false,
    },
    { id: 'vitestDocs', cmd: ['npx', 'vitest', 'run', '--reporter=dot', ...DOC_SPECS], docSensitive: true },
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
  const acks = []
  let docArtifacts = 0
  for (const g of gates) {
    if (g.ok) continue
    if (g.docSensitive && mergeStatus === 'DOCS_RESOLVED') docArtifacts++
    else if (g.ackSensitive) acks.push(g.id)
    else reasons.push(g.id)
  }
  // broken 优先：真回退不能被「待确认」稀释掉。
  if (reasons.length > 0) return { verdict: 'broken', reasons }
  if (acks.length > 0) return { verdict: 'needs-ack', reasons: acks }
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
    needsAck: steps.filter((s) => s.judgement.verdict === 'needs-ack').length,
    broken: steps.filter((s) => s.judgement.verdict === 'broken').length,
    blocked: steps.filter((s) => s.judgement.verdict === 'blocked').length,
    firstBroken: first('broken')?.label ?? null,
    firstNeedsAck: first('needs-ack')?.label ?? null,
    firstBlocked: first('blocked')?.label ?? null,
  }
}

const MARK = { green: '✅', 'doc-artifact': '📄', 'needs-ack': '👀', broken: '❌', blocked: '⛔' }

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
  // 门禁脚本本身可能还不存在于基线里（2026-12-08 实测：explorer-v2 上既没有
  // v1-parity-check.mjs 也没有 v2-surface-check.mjs，它们随 PR 一起进来）。
  // 这种情况必须记 skipped —— 把它当 failed 会让「第一条 PR」就报红，
  // 整条阶梯的结论被一个「工具还没生出来」的假象带偏。
  if (gate.needs && !existsSync(join(cwd, gate.needs))) {
    return { ...toGateResult(gate, true, `跳过：${gate.needs} 不在该级基线里`), skipped: true }
  }
  const r = spawnSync(gate.cmd[0], gate.cmd.slice(1), {
    cwd,
    encoding: 'utf8',
    timeout: 15 * 60 * 1000,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  return toGateResult(gate, r.status === 0, out)
}

/**
 * 纯函数：把「门禁定义 + 执行结果」合成一条记录。
 *
 * 为什么单独抽出来（2026-12-08 踩到的）：第一版 runGate 手写了返回对象，
 * 只抄了 docSensitive，**漏了 ackSensitive** —— 于是 needs-ack 分支永远进不去，
 * 14 级里 2 级照旧报「真断」。而单测是直接传 gate 对象给 judgeStep 的，全绿。
 * 「单测绿、接线断」正是 12-07 记下的那类问题，这次换了个位置又出现。
 * 现在这条路径有了可单测的缝：测试断言 flag 必须活着穿过 runGate。
 */
export function toGateResult(gate, ok, out) {
  const base = {
    id: gate.id,
    ok,
    docSensitive: Boolean(gate.docSensitive),
    ackSensitive: Boolean(gate.ackSensitive),
    tail: String(out ?? '').trim().split('\n').slice(-4).join('\n'),
  }
  return base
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

    // ⚠️ 新 worktree 里没有 node_modules，`npm run build` / `npx vitest` 会直接
    // 「Cannot find module」。软链主仓库的依赖即可——阶梯只读源码跑门禁，不装包。
    // 不链的话 fast 档看不出问题，--full 档每级都假红，是最容易自欺的一种失败。
    const mainModules = join(process.cwd(), 'node_modules')
    if (existsSync(mainModules)) {
      try {
        symlinkSync(mainModules, join(wt, 'node_modules'), 'dir')
      } catch (e) {
        console.error(`⚠️ 无法软链 node_modules：${e.message}（--full 档的 build/vitest 会假红）`)
      }
    } else {
      console.error('⚠️ 主仓库没有 node_modules，先 npm ci（否则 build/vitest 门禁不可用）')
    }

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
    for (const g of s.gates) {
      if (g.skipped) console.log(`      ↳ 跳过 ${g.id}：${g.tail}`)
      else if (!g.ok) console.log(`      ↳ 门禁红：${g.id}${g.docSensitive ? '（读 docs，中途态可失真）' : ''}`)
    }
    if (s.judgement.verdict === 'broken') console.log(`      ↳ 真断点：${s.judgement.reasons.join(', ')}`)
    if (s.judgement.verdict === 'needs-ack') console.log(`      ↳ 待人工确认：${s.judgement.reasons.join(', ')}（读 tail 判断是回退还是有意变更）`)
  }
  console.log(
    `\n合计 ${summary.total} 级：${summary.green} 绿 / ${summary.docArtifact} 仅文档失真 / ${summary.needsAck} 待确认 / ${summary.broken} 真断 / ${summary.blocked} 卡住`,
  )
  if (summary.firstBroken) console.log(`⚠️ 首个真断点：${summary.firstBroken}`)
  if (summary.firstNeedsAck) console.log(`👀 首个待确认：${summary.firstNeedsAck}`)
  if (summary.firstBlocked) console.log(`⛔ 首个合不进去的：${summary.firstBlocked}`)
  process.exitCode = summary.broken > 0 || summary.blocked > 0 ? 2 : 0
}

if (process.argv[1]?.endsWith('merge-ladder.mjs')) {
  main().catch((e) => {
    console.error(`❌ ${e.message}`)
    process.exit(1)
  })
}

#!/usr/bin/env node
// scripts/v1-parity-check.mjs
// ─────────────────────────────────────────────────────────────
// v1 → v2 路由对等清单的一致性门禁（P5-8 切换就绪的第 1 块基石）
//
// 为什么需要它：
//   `docs/v1-parity-checklist.md` §2.1 的「v1 路由与 v2 现状对照」表是**手写**的，
//   而手写清单在本项目已经腐烂过三次（视图漏 8 个、基线落后 231/238/4 条、状态与路由矛盾）。
//   §2.1 表同样有过事实错误：初稿把 v1「区块哈希搜索」算成功能（实为永不可达分支）、
//   把 `CJDAO多签`/`Timelock0` 算成缺失合约（v1 里已注释）。
//
//   切换判据是「清单 100% 打勾」，那么这份清单本身必须**可执行核验**，
//   否则「100% 打勾」只是把三处手写错误变成了发布依据。
//
// 本脚本做四件事，每件都会失败：
//   1. v1 路由全集：从 v1 `app/app.js` 的 `when(...)` 解析（有 v1 仓库时），
//      与提交在仓库里的快照 `docs/reference/v1-routes.snapshot.json` 双向比对。
//      防「v1 加了一条路由，v2 清单不知道」。
//   2. 清单完备性：v1 每条路由在 `docs/reference/v1-parity-manifest.json` 里
//      必须出现且只出现一次；清单里也不许有 v1 不存在的气泡条目。
//   3. 状态诚实性：声明 `full`/`partial` 的条目，其 v2 路由必须真实存在于
//      `src/router/index.ts`；声明 `missing` 的条目，其 v2 路由必须**不存在**。
//      （后者是「合入后忘了改清单」的自动报警：PR 一合入，本门禁立刻变红。）
//   4. 摘要自洽：manifest 里的 summary 计数必须等于实际逐条统计。
//
// 用法：
//   node scripts/v1-parity-check.mjs                 # 完整检查
//   node scripts/v1-parity-check.mjs --refresh-snapshot   # 用 v1 仓库重生成快照
//   V1_REPO=/path/to/explorer node scripts/v1-parity-check.mjs   # 指定 v1 仓库
//
// 退出码：0 = 通过；1 = 有失败项
// ─────────────────────────────────────────────────────────────

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const ROOT = join(__dirname, '..')
export const SNAPSHOT_FILE = 'docs/reference/v1-routes.snapshot.json'
export const MANIFEST_FILE = 'docs/reference/v1-parity-manifest.json'
export const V2_ROUTER_FILE = 'src/router/index.ts'

/** v1 仓库默认位置（本地开发机）；CI 上不存在时跳过「与活仓库比对」，只用快照。 */
export function defaultV1Repo() {
  return process.env.V1_REPO || join(process.env.HOME || '', 'git', 'explorer')
}

// ── 1. 解析 ───────────────────────────────────────────────────

/**
 * 从 v1 `app/app.js` 解析 ngRoute 的 `when(...)` 表。
 *
 * 只认 `when('<path>', { ... templateUrl: '<tpl>' ... })` 这一种形态。
 * 刻意不做「宽松兜底」：v1 路由表若被改成别的写法，这里应当报空并让人来看，
 * 而不是静默返回一个更小的集合让门禁假绿。
 */
export function parseV1Routes(source) {
  const routes = []
  // 注意 `$routeProvider.` 与 `when(` 之间在 v1 源码里有换行，故 `\.\s*when(`，
  // 不能写成 `\.when(`（2026-12-04 第一版就是这么错的：返回 0 条路由却「成功」）。
  const whenRe = /\.\s*when\(\s*'([^']+)'\s*,\s*\{([\s\S]*?)\}\s*\)/g
  let match
  while ((match = whenRe.exec(source)) !== null) {
    const [, path, body] = match
    const templateUrl = /templateUrl:\s*'([^']+)'/.exec(body)?.[1]
    const controller = /controller:\s*'([^']+)'/.exec(body)?.[1]
    if (!templateUrl) continue // `otherwise({redirectTo})` 之类不算路由
    routes.push({ path: normalizeV1Path(path), templateUrl, controller: controller ?? null })
  }
  return routes
}

/** v1 路由带尾斜杠（`/jnsvote/`、`/core/checkin/`），归一化掉便于比对。 */
export function normalizeV1Path(path) {
  if (path === '/') return '/'
  return path.replace(/\/+$/, '')
}

/**
 * 从 v2 `src/router/index.ts` 解析已注册的 path 字面量。
 *
 * 用正则而不是 AST 是刻意的：本文件只关心「path 字面量集合」，
 * 而 path 在 v2 路由表里全部是静态字符串（props 函数里的参数不算路由）。
 */
export function parseV2Routes(source) {
  // `path:` 在真实路由表里位于行首，但单行写法 `{ path: '/a', ... }` 也合法。
  // 故接受「行首」或「{ / , 之后」两种位置；不锚定 /g 之外的上下文以免误吞 props 里的字符串。
  return [...source.matchAll(/(?:^|[{,])\s*path:\s*'([^']+)'/gm)].map(match => match[1])
}

/**
 * v1 工具集是**静态 html 文件**（不走 ngRoute，也不在 app.js 里被引用），
 * 所以只能扫文件系统。2026-12-04 第一版试图从 app.js 正则捞路径，结果恒为 0——
 * 这类「扫不到就返回空」的实现必须配空集合守卫，否则清单完备性检查会空转变绿。
 */
export function scanStaticToolPages(v1Repo) {
  const toolsDir = join(v1Repo, 'app/tools')
  if (!existsSync(toolsDir)) return []
  const pages = []
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.html')) pages.push(relative(toolsDir, full).split('\\').join('/'))
    }
  }
  walk(toolsDir)
  return pages.sort()
}

// ── 2. 比对 ───────────────────────────────────────────────────

/** 双向比对 v1 路由全集：快照 vs 活仓库。返回错误数组。 */
export function diffRouteSets(snapshotRoutes, liveRoutes) {
  const errors = []
  const snapshotPaths = snapshotRoutes.map(route => route.path).sort()
  const livePaths = liveRoutes.map(route => route.path).sort()
  for (const path of livePaths) {
    if (!snapshotPaths.includes(path)) errors.push(`v1 新增路由未进快照：${path}（跑 --refresh-snapshot）`)
  }
  for (const path of snapshotPaths) {
    if (!livePaths.includes(path)) errors.push(`快照里有 v1 已不存在的路由：${path}`)
  }
  return errors
}

/**
 * 校验清单本身：完备性 + 状态诚实性 + 摘要自洽。
 *
 * @param manifest     docs/reference/v1-parity-manifest.json 解析结果
 * @param v1RoutePaths v1 路由的 path 全集（快照）
 * @param v2RoutePaths v2 已注册的 path 全集
 */
const STATUSES = ['full', 'partial', 'missing']

/**
 * 单条目的状态诚实性校验。
 * @param scoped  该组（routes / staticTools）允许的 v2 路由集合
 * @returns 错误信息数组（不含前缀）
 */
export function checkEntry(entry, v2RoutePaths) {
  const label = entry.v1Path
  const errors = []
  if (!STATUSES.includes(entry.status)) {
    errors.push(`${label} 状态非法：${entry.status}（只允许 ${STATUSES.join(' / ')}）`)
    return errors
  }
  const v2Paths = entry.v2Paths
  if (!Array.isArray(v2Paths)) {
    errors.push(`${label} 的 v2Paths 必须是数组`)
    return errors
  }
  for (const v2Path of v2Paths) {
    if (!v2RoutePaths.includes(v2Path)) {
      errors.push(`${label} 声明 v2 路由 ${v2Path}，但 ${V2_ROUTER_FILE} 里没有这条路由`)
    }
  }
  if (entry.status === 'missing' && v2Paths.length > 0) {
    errors.push(`${label} 标记 missing 却登记了 v2Paths（说好的缺失呢）`)
  }
  if (entry.status !== 'missing' && v2Paths.length === 0) {
    errors.push(`${label} 标记 ${entry.status} 却没有任何 v2 路由`)
  }
  if (entry.status === 'full' && entry.gaps?.length) {
    errors.push(`${label} 标记 full 却还列着缺口：${entry.gaps.join('、')}`)
  }
  if (entry.status === 'partial' && !entry.gaps?.length) {
    errors.push(`${label} 标记 partial 却没写缺口（缺口必须可数，否则无法判断何时打勾）`)
  }
  return errors
}

export function checkManifest(manifest, v1RoutePaths, v2RoutePaths) {
  const errors = []
  const entries = manifest.routes ?? []

  // 2.1 完备性（双向）
  const listed = entries.map(entry => entry.v1Path)
  const dupes = listed.filter((path, index) => listed.indexOf(path) !== index)
  for (const path of new Set(dupes)) errors.push(`清单里重复登记：${path}`)
  for (const path of v1RoutePaths) {
    if (!listed.includes(path)) errors.push(`v1 路由未登记到清单：${path}`)
  }
  for (const path of listed) {
    if (!v1RoutePaths.includes(path)) errors.push(`清单登记了 v1 不存在的路由：${path}`)
  }

  // 2.2 状态诚实性（routes + staticTools 两组都要过）
  for (const entry of entries) errors.push(...checkEntry(entry, v2RoutePaths))
  const staticEntries = manifest.staticTools ?? []
  for (const entry of staticEntries) errors.push(...checkEntry(entry, v2RoutePaths))

  // 2.3 stale-missing：声明 missing 但 v2 里已经有对应路由了 —— 直接判失败，不给逃生口。
  //
  // 第一版给了一个 `whyStillMissing` 自由文本豁免，实测发现它是**永久免死金牌**：
  // PR 一合入，理由（「PR #105 尚未合入」）就变成假话，而门禁照样放行。
  // 现在按语义硬判：missing = 「连页面都没有」。只要路由存在，就必须翻成 partial/full；
  // 若「页面在但功能没做完」，那本来就该是 partial 而不是 missing。
  //
  // ⚠️ 2026-12-15 修复盲区：stale-missing 原来只扫 `entries`（routes），**不扫 staticTools**。
  // 后果：`/tools/contractx/index.html` 的 `expectV2Path: /tools/custom` 明明已在 v2 注册，
  // 它却一直停在 `missing`，门禁永远不报 —— 正是本条 2.3 自己定义要拦的那种腐烂。
  // 现在两组都扫（staticTools 的 v1Path 是 html 文件名形式，target 靠 expectV2Path 或 guessV2Path）。
  const staleHints = []
  for (const [group, groupEntries] of [['routes', entries], ['staticTools', staticEntries]]) {
    for (const entry of groupEntries) {
      if (entry.status !== 'missing') continue
      const targets = entry.expectV2Path ? [entry.expectV2Path] : [guessV2Path(entry.v1Path)].filter(Boolean)
      for (const target of targets) {
        if (!v2RoutePaths.includes(target)) continue
        errors.push(
          `${entry.v1Path} 标记 missing，但 v2 已有路由 ${target}`
          + ` —— 必须翻为 partial/full（missing 的语义是「连页面都没有」）【${group}】`,
        )
        staleHints.push(`${entry.v1Path} → ${target}`)
      }
    }
  }

  // 2.4 摘要自洽（两组各一对 summary）
  const actual = countByStatus(entries)
  const actualStatic = countByStatus(staticEntries)
  for (const [name, declared, real] of [
    ['summary', manifest.summary ?? {}, actual],
    ['summaryStaticTools', manifest.summaryStaticTools ?? {}, actualStatic],
  ]) {
    for (const status of STATUSES) {
      if (declared[status] !== real[status]) {
        errors.push(`${name}.${status} 写的是 ${declared[status]}，实际 ${real[status]}`)
      }
    }
    if (declared.total !== real.total) {
      errors.push(`${name}.total 写的是 ${declared.total}，实际 ${real.total}`)
    }
  }

  // 注意：这里字段名刻意叫 switchReady 而不是 ready —— 它是 { ready, pending } 对象，
  // 叫 ready 会让人写成 `const { ready } = checkManifest(...)` 然后拿到一个恒真值。
  // 2026-12-04 实测正是这么写错的：markdown 分支报「切换就绪」，实际 13 项未打勾。
  return { errors, staleHints, actual, actualStatic, switchReady: isSwitchReady(manifest) }
}

/**
 * 切换就绪判定（P5-8 的唯一判据）：两组条目里不得有 missing / partial。
 * 返回未打勾的条目清单，供报告直接输出。
 */
export function isSwitchReady(manifest) {
  const pending = []
  for (const [group, items] of [
    ['routes', manifest.routes ?? []],
    ['staticTools', manifest.staticTools ?? []],
  ]) {
    for (const entry of items) {
      if (entry.status !== 'full') pending.push({ group, ...entry })
    }
  }
  return { ready: pending.length === 0, pending }
}

export function countByStatus(entries) {
  const counts = { total: entries.length, full: 0, partial: 0, missing: 0 }
  for (const entry of entries) {
    if (entry.status in counts) counts[entry.status] += 1
  }
  return counts
}

/**
 * 由 v1 路由猜 v2 同名路由（去掉前导 `/` 后统一前缀）。
 * 只用于 stale-missing 提示，不参与状态判定。
 */
export function guessV2Path(v1Path) {
  if (v1Path === '/') return '/'
  if (v1Path.startsWith('/cryptojunks')) return '/cryptojunks'
  if (v1Path.startsWith('/redpacket')) return '/redpacket'
  if (v1Path.startsWith('/did/')) return '/did/:name'
  return null
}

// ── 3. Markdown 渲染（给文档用，避免再手写一份会腐烂的对照表）──────

/**
 * 由清单直接渲染 §2.1 的对照表片段。
 * 手写表已经腐烂过四次，这里让文档与清单同源：改清单 = 改文档。
 */
export function renderMarkdownTable(manifest) {
  const icon = { full: '✅ 对等', partial: '🟡 部分', missing: '❌ 缺失' }
  const row = entry => {
    const v2 = entry.v2Paths?.length ? entry.v2Paths.map(path => '`' + path + '`').join(' / ') : '❌ 无'
    const gap = entry.gaps?.length ? `（${entry.gaps.length} 项缺口）` : ''
    return `| \`${entry.v1Path}\` | ${v2} | ${icon[entry.status]}${gap} |`
  }
  return [
    '| v1 路由 | v2 对应 | 对等状态 |',
    '|---|---|---|',
    ...(manifest.routes ?? []).map(row),
    '',
    '| v1 工具页 | v2 对应 | 对等状态 |',
    '|---|---|---|',
    ...(manifest.staticTools ?? []).map(row),
  ].join('\n')
}

// ── 4. 人读版表格 drift 检查（2026-12-18 补）──────────────────
//
// 背景：§2.1 的人读表曾长期写着 🟡/❌，manifest 早已全 full —— 文档内还写着
// 「以 manifest 为准」，但**没有任何会失败的检查**去核对这句话。
// 结果是 12-15 全量复核后，表里 6 行（/、/block、/address、/tools、/tools/core、
// /tools/contractx）至今仍写着 11 月的旧结论（例如「区块哈希入参在 PR #99，未合入」）。
//
// 这里按 manifest 复算 §2.1 表的每一行状态图标，不一致即报错；
// 并双向核对「表里有的行 manifest 必须有，反之亦然」。

const CHECKLIST_SECTION = { start: '### 2.1', end: '### 2.2' }
const STATUS_ICON = { full: '✅', partial: '🟡', missing: '❌' }

/** 取出 §2.1 小节的文本（不含标题行本身）。找不到节返回 null。 */
export function extractChecklistSection(markdown) {
  const start = markdown.indexOf(CHECKLIST_SECTION.start)
  if (start < 0) return null
  const end = markdown.indexOf(CHECKLIST_SECTION.end, start)
  return markdown.slice(start, end < 0 ? undefined : end)
}

/**
 * 校验人读版清单 §2.1 表与 manifest 的状态一致性。
 *
 * @returns { errors: string[] } 空数组 = 一致
 */
export function checkChecklistTable(markdown, manifest) {
  const errors = []
  const section = extractChecklistSection(markdown)
  if (section === null) return { errors: ['找不到 ### 2.1 小节（表结构变了就拒绝对空表放行）'] }

  const rows = []
  for (const line of section.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|') || !trimmed.startsWith('| `')) continue
    const cells = trimmed.split('|').map(cell => cell.trim())
    // cells[0] 是空串（行首 |），cells[1..4] 分别是 v1 / v1 页面 / v2 / 状态
    if (cells.length < 5) continue
    const raw = cells[1].match(/^`([^`]+)`/)?.[1]
    if (!raw) continue
    rows.push({ path: normalizeV1Path(raw.replace(/^\/#/, '')), statusCell: cells[4] })
  }
  if (!rows.length) return { errors: ['§2.1 表里没解析出任何行（解析器失效，拒绝空表假绿）'] }

  const entries = [...(manifest.routes ?? []), ...(manifest.staticTools ?? [])]
  const byPath = new Map(entries.map(entry => [entry.v1Path, entry]))

  for (const row of rows) {
    const entry = byPath.get(row.path)
    if (!entry) {
      errors.push(`§2.1 表里登记了 manifest 没有的 v1 路径：${row.path}`)
      continue
    }
    const expected = STATUS_ICON[entry.status]
    const actual = row.statusCell.match(/^(✅|🟡|❌)/)?.[1]
    if (!actual) {
      errors.push(`§2.1 表 ${row.path} 的状态列没有 ✅/🟡/❌ 标记：${row.statusCell.slice(0, 40)}`)
    } else if (actual !== expected) {
      errors.push(
        `§2.1 表 ${row.path} 写 ${actual}，manifest 是 ${entry.status}（应为 ${expected}）`
        + ' —— 以 manifest 为准改表，或改 manifest 并重跑 check:parity',
      )
    }
  }

  const listed = new Set(rows.map(row => row.path))
  for (const entry of entries) {
    if (!listed.has(entry.v1Path)) errors.push(`manifest 的条目没出现在 §2.1 表里：${entry.v1Path}`)
  }

  return { errors }
}

// ── 4.5 §2.3 字段级清单「引用即校验」（2026-12-23 补）──────────
//
// 背景：§2.1 路由表 2026-12-18 起有 checkChecklistTable 逐行守状态，
// 但 §2.3 字段级清单是**散文表、没有任何门禁** → 12-09 与 12-21 各腐烂 15 行 /
// 7 行（写「❌ 未实现」而代码早在半月前合入）。两次都是人肉逐页复核才纠回来。
//
// 这里只做**能机器判的那一半**：§2.3 里用反引号点名的仓内文件必须真实存在。
// 文件名漂移/被删但仍写「✅ 有 xxx.ts」是腐烂的第一形态，且 100% 可离线判。
// 文案语义（是否 bug 当特性、口径对不对）机器判不了，留给人工复核注。
//
// 两处豁免（必须是「写清理由」的显式清单，不是静默白名单）：
//   1) v1 源文件（abi-decoder.js / solcWorker.js / contractVerificationService.js /
//      golden_idx.json）—— 在 v1 仓库里，v2 没有同名文件，是对照引文；
//   2) 已作废条目（PR #92 撤销的 src/utils/energy.ts / scripts/smoke-energy.mjs /
//      tests/energy.spec.ts）—— 文中明写「PR #92 已关闭…全部作废」。
// 反向：豁免清单里的条目若**现在存在**了 → 说明豁免过期，同样报错。

export const FIELD_REF_ALLOW = new Map([
  ['abi-decoder.js', 'v1 源文件（对照引文，v2 无同名文件）'],
  ['solcWorker.js', 'v1 源文件（对照引文）'],
  ['contractVerificationService.js', 'v1 源文件（对照引文）'],
  ['golden_idx.json', 'v1 源脚本产物（对照引文）'],
  ['src/utils/energy.ts', 'PR #92 已关闭，文中明写全部作废'],
  ['scripts/smoke-energy.mjs', 'PR #92 已关闭，文中明写全部作废'],
  ['tests/energy.spec.ts', 'PR #92 已关闭，文中明写全部作废'],
])

const REF_ROOTS = ['', 'src/', 'src/components/', 'src/views/', 'src/utils/', 'src/config/', 'src/contracts/', 'tests/', 'scripts/', 'docs/']

/** 取 §2.3 小节的文本。找不到返回 null。 */
export function extractFieldSection(markdown) {
  const start = markdown.indexOf('### 2.3')
  if (start < 0) return null
  const rest = markdown.slice(start + 7)
  const next = rest.search(/^## /m)
  return next < 0 ? rest : rest.slice(0, next)
}

/** §2.3 里看着像「仓内文件」的反引号 token。 */
export function fieldFileRefs(markdown) {
  const section = extractFieldSection(markdown)
  if (section === null) return null
  const out = new Set()
  for (const m of section.matchAll(/`([^`]+)`/g)) {
    const t = m[1].trim()
    if (!t || t.includes('{') || t.includes('*') || t.includes(' ')) continue
    if (/^(src|tests|docs|scripts)\//.test(t)
      || /^(components|utils|config)\//.test(t)
      || /^[A-Za-z0-9_][\w.-]*\.(vue|ts|mjs|js|json|md|sol)$/.test(t)) out.add(t)
  }
  return [...out].sort()
}

/**
 * 校验 §2.3 点名的仓内文件是否存在。
 * @param {string} markdown v1-parity-checklist.md 全文
 * @param {string} root 仓库根
 * @param {{ exists?: (p: string) => boolean }} [opts] 便于单测注入
 */
export function checkFieldRefs(markdown, root, opts = {}) {
  const errors = []
  const exists = opts.exists ?? (p => existsSync(p))
  const section = extractFieldSection(markdown)
  if (section === null) return { errors: ['找不到 ### 2.3 小节（表结构变了就拒绝对空表放行）'], refs: 0 }
  const refs = fieldFileRefs(markdown) ?? []
  if (!refs.length) return { errors: ['§2.3 里没解析出任何文件引用（解析器失效，拒绝空表假绿）'], refs: 0 }

  for (const ref of refs) {
    const allow = FIELD_REF_ALLOW.get(ref)
    const found = REF_ROOTS.map(r => join(root, r + ref)).find(p => exists(p))
    if (allow) {
      if (found) errors.push(`§2.3 豁免清单已过期：${ref} 现在存在了（理由：${allow}）→ 请从 FIELD_REF_ALLOW 删除`)
      continue
    }
    if (!found) errors.push(`§2.3 引用的文件不存在：${ref}（文档写「有 xxx」但仓里没有 → 要么文档腐烂，要么路径写错）`)
  }
  return { errors, refs: refs.length }
}

// ── 3. CLI ────────────────────────────────────────────────────

function readJson(file) {
  return JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'))
}

export function buildSnapshot(v1Repo) {
  const appJs = readFileSync(join(v1Repo, 'app/app.js'), 'utf8')
  return {
    source: `${v1Repo}/app/app.js`,
    routes: parseV1Routes(appJs),
    staticToolPages: scanStaticToolPages(v1Repo),
  }
}

/**
 * 清单「复核时点」落后主线多少 commit（2026-12-17 补）。
 *
 * 为什么要报：lastVerified.v2Commit 是手写的，11-19 记过这个隐患 ——
 * 复核停在旧 commit 时，未打勾项不能照抄旧结论。12-15 复核是 6446daa，
 * 之后主线又走了 20+ 个 commit，没人会主动回头看这个字段。
 *
 * 判据刻意宽松：**只提示、不判失败**。清单落后是事实状态而非门禁错误
 * （切没切由 missing/partial 判定）；而且 CI 的 checkout 默认 fetch-depth=1
 * 拿不到历史，那里必须静默跳过而不是报错。
 */
export function readGitBehind(commit, cwd = ROOT) {
  if (!commit) return null
  const run = args => spawnSync('git', args, { cwd, encoding: 'utf8' })
  const exists = run(['cat-file', '-e', `${commit}^{commit}`])
  if (exists.status !== 0) return null
  const count = run(['rev-list', '--count', `${commit}..HEAD`])
  if (count.status !== 0) return null
  const n = Number(count.stdout.trim())
  return Number.isFinite(n) ? n : null
}

export function lastVerifiedNotice(lastVerified, { behind } = {}) {
  const commit = lastVerified?.v2Commit
  if (!commit || typeof behind !== 'number' || behind <= 0) return null
  const date = lastVerified?.date ? `（${lastVerified.date}）` : ''
  return `⚠️  stale：对等清单的 lastVerified 停在 ${commit}${date}，主线已前进 ${behind} 个 commit `
    + '—— 未打勾项请重读代码复核，不要照抄旧结论'
}

function main() {
  const args = process.argv.slice(2)
  const v1Repo = defaultV1Repo()
  const snapshotPath = resolve(ROOT, SNAPSHOT_FILE)

  // 空集合守卫：解析器失效时绝不能「静默成功」——0 条路由会让完备性检查空转变绿。
  const assertNonEmpty = routes => {
    if (!routes.length) {
      console.error('❌ 未解析出任何 v1 路由：v1 app.js 结构可能已变，拒绝用空清单放行')
      process.exit(1)
    }
  }

  if (args.includes('--markdown')) {
    const manifest = readJson(MANIFEST_FILE)
    const snapshot = readJson(SNAPSHOT_FILE)
    const v2Routes = parseV2Routes(readFileSync(resolve(ROOT, V2_ROUTER_FILE), 'utf8'))
    const { actual, actualStatic, switchReady } = checkManifest(
      manifest, snapshot.routes.map(route => route.path), v2Routes,
    )
    const { ready, pending } = switchReady
    console.log('<!-- 由 scripts/v1-parity-check.mjs --markdown 生成，请勿手改 -->')
    console.log('')
    console.log(renderMarkdownTable(manifest))
    console.log('')
    console.log(
      `**合计**：${actual.total} 条 v1 路由（full ${actual.full} / partial ${actual.partial} / `
      + `missing ${actual.missing}）；工具页 ${actualStatic.total} 个（full ${actualStatic.full} / `
      + `partial ${actualStatic.partial} / missing ${actualStatic.missing}）。`,
    )
    console.log(ready
      ? '**切换就绪**：全部对等项已打勾，v1 可安全 302。'
      : `**尚未切换就绪**：还有 ${pending.length} 项未打勾。`)
    return
  }

  if (args.includes('--refresh-snapshot')) {
    if (!existsSync(join(v1Repo, 'app/app.js'))) {
      console.error(`❌ 找不到 v1 仓库：${join(v1Repo, 'app/app.js')}（用 V1_REPO=... 指定）`)
      process.exit(1)
    }
    const snapshot = buildSnapshot(v1Repo)
    assertNonEmpty(snapshot.routes)
    writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`)
    console.log(`✅ 已重写快照：${SNAPSHOT_FILE}（${snapshot.routes.length} 条路由 / ${snapshot.staticToolPages.length} 个工具页）`)
    return
  }

  const errors = []
  if (!existsSync(snapshotPath)) {
    console.error(`❌ 缺少 ${SNAPSHOT_FILE}`)
    process.exit(1)
  }
  const snapshot = readJson(SNAPSHOT_FILE)
  const manifest = readJson(MANIFEST_FILE)
  const v2Routes = parseV2Routes(readFileSync(resolve(ROOT, V2_ROUTER_FILE), 'utf8'))

  // 与活的 v1 仓库比对（本地有才做；CI 上没有 v1 仓库）
  if (existsSync(join(v1Repo, 'app/app.js'))) {
    const live = buildSnapshot(v1Repo).routes
    errors.push(...diffRouteSets(snapshot.routes, live))
  } else {
    console.log(`ℹ️  未找到 v1 仓库（${v1Repo}），仅用快照校验清单`)
  }

  const { errors: manifestErrors, staleHints, actual, actualStatic } = checkManifest(
    manifest,
    snapshot.routes.map(route => route.path),
    v2Routes,
  )
  errors.push(...manifestErrors)

  const checklistText = readFileSync(resolve(ROOT, 'docs/v1-parity-checklist.md'), 'utf8')
  // 人读版 §2.1 表 vs manifest（2026-12-18 补）：此前 6 行状态腐烂近一个月无人发现
  errors.push(...checkChecklistTable(checklistText, manifest).errors)
  // §2.3 字段级清单引用的仓内文件必须存在（2026-12-23 补）：此前该节无任何门禁，腐烂过两次
  const fieldRefs = checkFieldRefs(checklistText, ROOT)
  errors.push(...fieldRefs.errors)

  for (const hint of staleHints) {
    console.log(`⚠️  stale：${hint} 的路由已存在，清单仍标记 missing —— 请核对并翻转状态`)
  }

  const staleness = lastVerifiedNotice(manifest.lastVerified, {
    behind: readGitBehind(manifest.lastVerified?.v2Commit),
  })
  if (staleness) console.log(staleness)

  if (errors.length) {
    console.error(`\n❌ v1 对等清单校验失败（${errors.length} 项）：`)
    for (const error of errors) console.error(`   · ${error}`)
    process.exit(1)
  }

  console.log(
    `✅ v1 对等清单通过：${actual.total} 条 v1 路由 `
    + `（full ${actual.full} / partial ${actual.partial} / missing ${actual.missing}），`
    + `v2 已注册 ${v2Routes.length} 条路由`,
  )
  console.log(
    `   工具页 ${actualStatic.total} 个（full ${actualStatic.full} / partial ${actualStatic.partial} / missing ${actualStatic.missing}）`,
  )
  // 切换就绪（P5-8）状态只报告、不判失败：未就绪是当前事实，不是门禁错误。
  const { ready, pending } = isSwitchReady(manifest)
  if (ready) {
    console.log('🔵 切换就绪：全部对等项已打勾，v1 可安全 302')
  } else {
    console.log(`⏳ 尚未切换就绪：还有 ${pending.length} 项未打勾`)
    for (const item of pending) {
      console.log(`   · [${item.status}] ${item.v1Path}`)
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main()
}

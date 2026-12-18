import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface RoadmapResult {
  errors: string[]
  viewCount: number
  moduleCount: number
}

/** Validate only section one. A mention elsewhere must not mask a missing row. */
export function checkRoadmap(markdown: string, viewFiles: readonly string[]): RoadmapResult {
  const errors: string[] = []
  const sections = markdown.split(/^## 一、当前 v2 实现状态总览\s*$/m)
  const section = sections[1]?.split(/^## /m)[0] ?? ''
  if (sections.length !== 2) errors.push('状态总览章节缺失或重复')
  const marker = section.indexOf('> **本表覆盖度自检')
  if (marker < 0) errors.push('覆盖度自检标记缺失')
  else if (section.indexOf('> **本表覆盖度自检', marker + 1) >= 0) errors.push('覆盖度自检标记重复')
  const beforeMarker = (marker < 0 ? '' : section.slice(0, marker)).replace(/\r\n/g, '\n')
  const tables = beforeMarker.split(/^\| # \| 功能模块 \| 状态 \| 实现位置 \| 备注 \|[ \t]*$/m)
  if (tables.length !== 2) errors.push('状态总览表头缺失或重复')
  const lines = (tables[1] ?? '').replace(/^\n/, '').split('\n')
  const separatorLine = (lines[0] ?? '').trim()
  const separators = separatorLine.split('|').slice(1, -1)
  if (!separatorLine.startsWith('|') || !separatorLine.endsWith('|') || separators.length !== 5 || separators.some(cell => !/^:?-{3,}:?$/.test(cell.trim()))) errors.push('表格分隔行无效')
  const rows: { id: number; content: string }[] = []
  let ended = false
  for (const line of lines.slice(1)) {
    if (!line.startsWith('|')) { ended = true; continue }
    if (ended) errors.push('表格被空行或其他文字断开')
    const match = /^\|\s*(\d+)\s*\|(.+)\|\s*$/.exec(line)
    if (!match) { errors.push('状态总览存在无效数据行'); continue }
    rows.push({ id: Number(match[1]), content: match[2]! })
  }
  if (!rows.length) errors.push('状态总览没有模块')
  if (rows.some((row, i) => row.id !== i + 1)) errors.push('模块编号必须从 1 连续且唯一')
  const listedFiles = new Set(rows.flatMap(row =>
    [...row.content.matchAll(/`([A-Za-z0-9_./-]+\.vue)`/g)].map(match => match[1]!),
  ))
  for (const file of viewFiles) {
    if (!listedFiles.has(file) && !listedFiles.has(`src/views/${file}`)) errors.push(`MISSING ${file}`)
  }
  const summary = marker < 0 ? '' : section.slice(marker).split(/\r?\n/, 1)[0]!
  const views = /共 \*\*(\d+)\*\* 个视图/.exec(summary)
  const modules = /本表 #1–#(\d+)/.exec(summary)
  if (!views || Number(views[1]) !== viewFiles.length) errors.push('自检视图数与 src/views 不一致')
  if (!modules || Number(modules[1]) !== rows.length) errors.push('自检末尾编号与实际模块数不一致')
  if (!/[（(]0 漏项[）)]/.test(summary)) errors.push('自检声明格式缺少 0 漏项')
  return { errors, viewCount: viewFiles.length, moduleCount: rows.length }
}

/** 状态列里的「完成/未完成」只能从这些标记判断，不接受裸文字。 */
const P5_STATUS_MARK = /[✅🟢⏳⛔🟡🔴❌]/
const P5_DONE_MARK = /[✅🟢]/

function splitSection(markdown: string, heading: RegExp): string | null {
  const parts = markdown.replace(/\r\n/g, '\n').split(heading)
  if (parts.length < 2) return null
  return parts[1] ?? ''
}

function tableRows(lines: string[]): string[] {
  const start = lines.findIndex(line => line.startsWith('|'))
  if (start < 0) return []
  const rows: string[] = []
  for (const line of lines.slice(start)) {
    if (!line.startsWith('|')) break
    rows.push(line)
  }
  return rows
}

/**
 * 校验 §二 的 P5 批次表与 §一 模块表的**交叉一致性**。
 *
 * 2026-12-16 发现：§一 模块表 #36~#39 早已 ✅，而 §二 P5 表从 11-17 立项起全是 ⏳，
 * 两份清单互相矛盾了一个月没人发现（check:roadmap 只覆盖 §一）。
 * 本函数补上这一格：
 *   1. P5 批次编号必须从 1 连续且唯一；
 *   2. 批次列必须是 `**P5-N ...**` 加粗形态，状态列必须带状态标记（不接受裸文字）；
 *   3. §一 里已 ✅ 的模块若引用了 P5-N，则 §二 该批次也必须已 ✅/🟢；
 *   4. §一 引用的 P5-N 在 §二 表里必须存在。
 * 没有 ### P5 章节时直接通过（轻量夹具不受影响）。
 */
export function checkP5Batches(markdown: string): { errors: string[] } {
  const errors: string[] = []
  const p5Section = splitSection(markdown, /^### P5[^\n]*$/m)
  if (p5Section === null) return { errors }
  if ((markdown.match(/^### P5[^\n]*$/gm) ?? []).length > 1) errors.push('### P5 章节重复')

  const body = p5Section.split(/^#{2,3} /m)[0] ?? ''
  const table = tableRows(body.split('\n'))
  if (table.length < 2) {
    errors.push('P5 批次表缺失')
    return { errors }
  }
  const header = table[0]!.split('|').slice(1, -1).map(cell => cell.trim())
  if (header.length !== 4 || header[0] !== '批次' || header[1] !== '内容' || header[2] !== '预估' || header[3] !== '状态') {
    errors.push('P5 批次表头必须为 | 批次 | 内容 | 预估 | 状态 |')
    return { errors }
  }
  if (!/^\|[\s:|-]+\|$/.test(table[1]!.trim())) errors.push('P5 批次表分隔行无效')

  const batches = new Map<number, string>()
  for (const line of table.slice(2)) {
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim())
    if (cells.length !== 4) { errors.push('P5 批次表存在列数不对的数据行'); continue }
    const label = cells[0]!
    const id = /^\*\*P5-(\d+)[^*]*\*\*$/.exec(label)
    if (!id) { errors.push(`P5 批次编号列必须为 **P5-N ...** 加粗形态：${label}`); continue }
    const n = Number(id[1])
    const status = cells[3]!
    if (!P5_STATUS_MARK.test(status)) errors.push(`P5-${n} 状态列缺少状态标记（✅/🟢/⏳ 等）：${status || '(空)'}`)
    if (batches.has(n)) errors.push(`P5-${n} 批次编号重复`)
    batches.set(n, status)
  }
  if (!batches.size) errors.push('P5 批次表没有数据行')
  const ids = [...batches.keys()].sort((a, b) => a - b)
  if (ids.some((id, i) => id !== i + 1)) errors.push('P5 批次编号必须从 1 连续且唯一')

  // §一 模块表里已经 ✅ 的模块引用了哪些 P5 批次
  const overview = splitSection(markdown, /^## 一、当前 v2 实现状态总览[ \t]*$/m)
  for (const line of (overview ?? '').split('\n')) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim())
    const status = cells[2] ?? ''
    if (!P5_DONE_MARK.test(status)) continue
    const refs = [...line.matchAll(/P5-(\d+)/g)].map(match => Number(match[1]))
    for (const n of new Set(refs)) {
      if (!batches.has(n)) { errors.push(`§一 模块引用了 P5-${n}，但 §二 P5 表没有该批次`); continue }
      if (!P5_DONE_MARK.test(batches.get(n)!)) {
        errors.push(`§一 模块已标 ✅，但 §二 P5-${n} 仍为「${batches.get(n)}」——两份清单矛盾`)
      }
    }
  }
  return { errors }
}

/** 收集仓库里可核验的相对路径（docs/、src/、scripts/ 等目录下的真实文件）。 */
export function collectRepoPaths(root: string): Set<string> {
  const paths = new Set<string>()
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`, rel)
      else paths.add(rel)
    }
  }
  for (const dir of ['docs', 'src', 'scripts', 'tests']) {
    try { walk(dir, dir) } catch { /* 目录不存在时忽略 */ }
  }
  return paths
}

const P5_PATH_TOKEN = /`([A-Za-z0-9_./-]+\.(?:vue|ts|md|json|mjs))`/g

/**
 * 「✅ 完成」的批次必须在状态列里给出**真实存在的**证据文件。
 * 防的是另一种腐烂：状态从别处抄来 ✅，引用的文件早已改名/删除。
 */
export function checkP5Evidence(markdown: string, paths: ReadonlySet<string>): { errors: string[] } {
  const errors: string[] = []
  const p5Section = splitSection(markdown, /^### P5[^\n]*$/m)
  if (p5Section === null) return { errors }
  const byName = new Set([...paths].map(p => p.split('/').pop()!))
  const body = p5Section.split(/^#{2,3} /m)[0] ?? ''
  for (const line of tableRows(body.split('\n')).slice(2)) {
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim())
    const id = /^\*\*P5-(\d+)/.exec(cells[0] ?? '')
    if (!id) continue
    const status = cells[3] ?? ''
    if (!P5_DONE_MARK.test(status)) continue
    const refs = [...status.matchAll(P5_PATH_TOKEN)].map(match => match[1]!)
    for (const ref of refs) {
      if (!paths.has(ref) && !byName.has(ref.split('/').pop()!)) {
        errors.push(`P5-${id[1]} 标为已完成，但引用的证据文件不存在：${ref}`)
      }
    }
  }
  return { errors }
}

export function checkRepository(root: string): RoadmapResult {
  const views = readdirSync(resolve(root, 'src/views'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.vue')).map(entry => entry.name)
  if (!views.length) throw new Error('src/views 没有视图，拒绝空目录假绿')
  const markdown = readFileSync(resolve(root, 'docs/feature-roadmap.md'), 'utf8')
  const result = checkRoadmap(markdown, views)
  result.errors.push(...checkP5Batches(markdown).errors)
  result.errors.push(...checkP5Evidence(markdown, collectRepoPaths(root)).errors)
  return result
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const result = checkRepository(process.argv[2] ?? process.cwd())
    if (result.errors.length) {
      console.error(result.errors.join('\n'))
      process.exitCode = 1
    } else {
      console.log(`路线图检查通过：${result.viewCount} 个视图，${result.moduleCount} 个模块，0 漏项`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

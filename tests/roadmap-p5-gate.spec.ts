// @vitest-environment node
import { expect, it } from 'vitest'
import { checkP5Batches, checkP5Evidence } from '../scripts/check-feature-roadmap'

const s1Header = '## 一、当前 v2 实现状态总览\n\n| # | 功能模块 | 状态 | 实现位置 | 备注 |\n|---|---------|------|---------|------|'
const s1Row = '| 1 | 红包 | ✅ 已完成 | `RedPacket.vue` | P5-5（见 §二） |'
const s1Summary = '> **本表覆盖度自检**：共 **1** 个视图，本表 #1–#1 已全部覆盖（0 漏项）。'
const p5Header = '### P5 — v1 对等补齐\n\n| 批次 | 内容 | 预估 | 状态 |\n|---|---|---|---|'
const p5 = (rows: string[]) => `## 二、待开发功能清单\n\n${p5Header}\n${rows.join('\n')}\n`
const row = (n: number, status: string) => `| **P5-${n} 批次${n}** | 内容 | 1 天 | ${status} |`

/** §一 写「P5-5」引用且模块已 ✅；§二 该批次却是 ⏳ → 这正是 2026-12-16 发现的那类矛盾。 */
const withS1 = (p5Rows: string[]) => `${s1Header}\n${s1Row}\n\n${s1Summary}\n\n${p5(p5Rows)}\n`

const rows1to5 = (status5: string) => [1, 2, 3, 4].map(n => row(n, '✅ 完成')).concat(row(5, status5))

it('编号连续且 §一 与 §二 同向 → 通过', () => {
  expect(checkP5Batches(withS1(rows1to5('✅ 完成'))).errors).toEqual([])
})

it('§一 模块已 ✅ 但 §二 对应批次仍 ⏳ → 失败', () => {
  const errors = checkP5Batches(withS1(rows1to5('⏳ 待开始'))).errors
  expect(errors.some(e => e.includes('P5-5'))).toBe(true)
})

it('§一 引用某批次但 §二 表里没有该行 → 失败', () => {
  const errors = checkP5Batches(withS1([1, 2, 3, 4].map(n => row(n, '✅ 完成')))).errors
  expect(errors.some(e => e.includes('P5-5'))).toBe(true)
})

it.each([
  ['编号跳号', [row(1, '✅ 完成'), row(2, '✅ 完成'), row(4, '✅ 完成'), row(5, '✅ 完成')]],
  ['编号重复', [row(1, '✅ 完成'), row(2, '✅ 完成'), row(3, '✅ 完成'), row(4, '✅ 完成'), row(4, '✅ 完成'), row(5, '✅ 完成')]],
  ['状态列无标记', rows1to5('完成')],
  ['状态列为空', rows1to5('')],
  ['批次列不以 ** 加粗', rows1to5('✅ 完成').map((r, i) => i === 4 ? '| P5-5 批次5 | 内容 | 1 天 | ✅ 完成 |' : r)],
] as const)('%s 应失败', (_, rows) => {
  expect(checkP5Batches(withS1(rows as string[])).errors.length).toBeGreaterThan(0)
})

it('没有 ### P5 章节时该检查跳过（单元夹具不受影响）', () => {
  expect(checkP5Batches(`${s1Header}\n${s1Row}\n\n${s1Summary}\n`).errors).toEqual([])
})

it('表头不对（缺预估列）→ 失败', () => {
  const doc = `## 二、待开发功能清单\n\n### P5 — v1 对等补齐\n\n| 批次 | 内容 | 状态 |\n|---|---|---|\n${row(5, '✅ 完成')}\n`
  expect(checkP5Batches(doc).errors.length).toBeGreaterThan(0)
})

it('已完成批次引用的证据文件不存在 → 失败（防「✅ 抄来的」）', () => {
  const status = '✅ 完成（`Ghost.vue` + `utils/nope.ts`）'
  const { errors } = checkP5Evidence(withS1(rows1to5(status)), new Set(['src/views/RedPacket.vue']))
  expect(errors).toHaveLength(2)
  expect(errors[0]).toContain('Ghost.vue')
})

it('证据文件按仓库内相对路径或同名文件都能认出', () => {
  const status = '✅ 完成（`views/RedPacket.vue`）'
  const byPath = checkP5Evidence(withS1(rows1to5(status)), new Set(['src/views/RedPacket.vue']))
  expect(byPath.errors).toEqual([])
})

it('未完成的批次不要求证据（⏳ 自然可以不写文件）', () => {
  const doc = withS1(rows1to5('⏳ 待开始'))
  // §一 里模块已 ✅ 会先被 checkP5Batches 拦下，这里单独验证证据检查不为难 ⏳ 行
  expect(checkP5Evidence(doc, new Set()).errors.filter(e => e.includes('不存在'))).toEqual([
    // 只有 §一 无关；P5-1~4 的 ✅ 行没写证据文件 → 应为空（它们状态列只有 ✅ 完成）
  ])
})

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ContractConsole from '../src/components/ContractConsole.vue'
import type { ConsoleEntry } from '../src/utils/contract-console'

/**
 * ContractConsole 视图层用例（component-gate 要求组件被 spec 直接 import）。
 *
 * 组件本身很薄（v-for 一段 pre），值钱的判据只有两条：
 *   1. 空态要说人话（「还没有操作」），不能是一片空白 —— 空白会让人以为记录坏了
 *   2. 级别要落到 class 上（v1 用颜色区分 error/success；只写文本不加 class 等于没区分）
 * 另外钉一条：entries 的顺序原样渲染（最新的在最下面，同 v1 的 append 语义）。
 */

const mk = (text: string, level: ConsoleEntry['level'] = 'info', ts = 0): ConsoleEntry => ({ ts, level, text })

describe('ContractConsole — 空态与渲染', () => {
  it('没有记录 → 显示空态提示，不渲染行', () => {
    const w = mount(ContractConsole, { props: { entries: [] } })
    expect(w.find('.ct-console-empty').text()).toContain('还没有操作')
    expect(w.findAll('.ct-console-line')).toHaveLength(0)
  })

  it('每条记录都渲染，顺序同 entries（最新的在最后）', () => {
    const entries = [mk('第一次', 'info', 1000), mk('第二次', 'success', 2000)]
    const w = mount(ContractConsole, { props: { entries } })
    const lines = w.findAll('.ct-console-line')
    expect(lines).toHaveLength(2)
    expect(lines[0].text()).toContain('第一次')
    expect(lines[1].text()).toContain('第二次')
  })

  it('级别落到 class 上（v1 靠颜色区分，只写文本等于没区分）', () => {
    const entries = [mk('ok', 'success'), mk('bad', 'error'), mk('plain', 'info')]
    const w = mount(ContractConsole, { props: { entries } })
    const lines = w.findAll('.ct-console-line')
    expect(lines[0].classes()).toContain('is-success')
    expect(lines[1].classes()).toContain('is-error')
    expect(lines[2].classes()).toContain('is-info')
  })

  it('头部显示条数（最近 N 条）', () => {
    const w = mount(ContractConsole, { props: { entries: [mk('a'), mk('b')] } })
    expect(w.find('.ct-console-hint').text()).toContain('2')
  })
})

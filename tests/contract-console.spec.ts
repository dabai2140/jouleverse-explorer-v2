import { describe, expect, it } from 'vitest'
import { formatConsoleTime, appendConsole, CONSOLE_MAX_ENTRIES, type ConsoleEntry } from '../src/utils/contract-console'

/**
 * 合约工具「操作记录」（v1 `tools/core/index.html` 的 `main-console` 对等）。
 *
 * 纯逻辑只有三件事：追加 / 裁剪到上限 / 时间戳格式化。
 * v1 的 console 没有上限（来回点几十次就滚不到底），这里补了上限 ——
 * 用例主要钉「裁剪丢的是最旧的，不是最新的」这一条（写反了会把刚发生的事丢掉）。
 */

const entry = (text: string, level: ConsoleEntry['level'] = 'info', ts = 1000) =>
  ({ text, level, ts })

describe('appendConsole — 追加与上限裁剪', () => {
  it('追加在末尾（时间顺序），返回新数组不改入参', () => {
    const before = [entry('a')]
    const after = appendConsole(before, { text: 'b', ts: 2000 })
    expect(before).toHaveLength(1)
    expect(after.map(e => e.text)).toEqual(['a', 'b'])
  })

  it('未给 level/ts 时默认 info + 当前时间', () => {
    const [e] = appendConsole([], { text: 'x' })
    expect(e.level).toBe('info')
    expect(typeof e.ts).toBe('number')
  })

  it('超出上限 → 丢最旧的，留下的最后一条是刚加的', () => {
    let list: ConsoleEntry[] = []
    for (let i = 0; i < 5; i++) list = appendConsole(list, { text: `op${i}` }, 3)
    expect(list.map(e => e.text)).toEqual(['op2', 'op3', 'op4'])
  })

  it('默认上限是 200', () => {
    expect(CONSOLE_MAX_ENTRIES).toBe(200)
  })
})

describe('formatConsoleTime — 本地时钟 HH:mm:ss', () => {
  it('定长 8 位（窄屏对齐，不用 ISO 串挤爆一行）', () => {
    const s = formatConsoleTime(new Date(2026, 11, 15, 9, 5, 7).getTime())
    expect(s).toBe('09:05:07')
  })
})

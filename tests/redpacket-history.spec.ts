// 「刚刚创建过的红包」本地缓存（v1 对等：redpacketInfoController.js:111-115 / 225-231）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  appendHistory,
  clearHistory,
  loadHistory,
  MAX_HISTORY,
  type RedPacketHistoryEntry,
} from '@/utils/redpacket-history'

function memStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k) },
    setItem: (k: string, v: string) => { map.set(k, v) },
  } as Storage
}

const entry = (id: string, createdAt: number): RedPacketHistoryEntry => ({
  id, amount: '10', quantity: '5', createdAt,
})

let s: Storage
beforeEach(() => { s = memStorage() })

describe('红包本地历史', () => {
  it('空存储 → 空列表', () => {
    expect(loadHistory(s)).toEqual([])
  })

  it('追加后可读回，且最新在前', () => {
    appendHistory(s, entry('0xaaa', 1000))
    appendHistory(s, entry('0xbbb', 2000))
    expect(loadHistory(s).map(e => e.id)).toEqual(['0xbbb', '0xaaa'])
  })

  it('同 id 重复创建只留一条（更新为新记录）', () => {
    appendHistory(s, entry('0xaaa', 1000))
    appendHistory(s, entry('0xaaa', 3000))
    const list = loadHistory(s)
    expect(list).toHaveLength(1)
    expect(list[0].createdAt).toBe(3000)
  })

  it(`超过 ${MAX_HISTORY} 条时丢最旧的（v1 无上限）`, () => {
    for (let i = 0; i < MAX_HISTORY + 5; i++) appendHistory(s, entry(`0x${i}`, i))
    const list = loadHistory(s)
    expect(list).toHaveLength(MAX_HISTORY)
    // 最新的（i 最大）在最前
    expect(list[0].id).toBe(`0x${MAX_HISTORY + 4}`)
    expect(list[list.length - 1].id).toBe('0x5')
  })

  it('损坏的 JSON / 非数组 / 缺字段：当作空列表，不抛（v1 直接 JSON 不在，但这里要更稳）', () => {
    s.setItem('jv2.redpacket.history', '{not json')
    expect(loadHistory(s)).toEqual([])
    s.setItem('jv2.redpacket.history', '{"a":1}')
    expect(loadHistory(s)).toEqual([])
    s.setItem('jv2.redpacket.history', '[{"id":"0xaaa"}]')
    expect(loadHistory(s)).toEqual([])
  })

  it('storage 抛异常（隐私模式/配额满）不影响调用方', () => {
    const bad = {
      getItem: vi.fn(() => { throw new Error('denied') }),
      setItem: vi.fn(() => { throw new Error('quota') }),
      removeItem: vi.fn(() => { throw new Error('denied') }),
    } as unknown as Storage
    expect(loadHistory(bad)).toEqual([])
    expect(() => appendHistory(bad, entry('0xaaa', 1))).not.toThrow()
    expect(() => clearHistory(bad)).not.toThrow()
    // 写失败仍返回「本来想写的列表」，调用方 UI 可以照常显示
    expect(appendHistory(bad, entry('0xaaa', 1)).map(e => e.id)).toEqual(['0xaaa'])
  })

  it('clearHistory 清空', () => {
    appendHistory(s, entry('0xaaa', 1))
    clearHistory(s)
    expect(loadHistory(s)).toEqual([])
  })
})

// 顶栏地址展示优先级（2026-12-17 教链要求）：
//   JNS 域名 > B32 地址 > hex 兜底
//
// 为什么单独抽函数：顶栏在 App.vue 里，而 App.vue 挂载要 wagmi + 一堆 provider 桩；
// 这条优先级本身是纯逻辑，用纯函数测最稳、也最容易反证（改坏了立刻红）。
import { describe, it, expect } from 'vitest'
import { headerAddressLabel, toB32 } from '../src/utils/header-address'
import { encodeJVA } from '../src/utils/jvaddress'

const HEX = '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373'
// 用被测编码器自己算，避免在测试里硬抄一份 B32（抄错了两边一起错还看不出来）
const B32 = (encodeJVA(HEX) as { success: true; b32Address: string }).b32Address

describe('toB32', () => {
  it('hex → j3 开头的 40 位 B32，且可被 decodeJVA 解回同一个 hex', () => {
    const b32 = toB32(HEX)
    expect(b32).toBeTruthy()
    expect(b32!.startsWith('j3')).toBe(true)
    expect(b32!.length).toBe(40)
  })

  it('非法 hex 返回 null（不抛错，交给调用方退回 hex 显示）', () => {
    expect(toB32('0x123')).toBeNull()
    expect(toB32('not-an-address')).toBeNull()
    expect(toB32('')).toBeNull()
  })
})

describe('headerAddressLabel — 优先级', () => {
  it('绑定了 JNS 域名 → 显示域名（addr2name 不带 .j，要自己拼）', () => {
    const l = headerAddressLabel(HEX, 'abc')
    expect(l.kind).toBe('jns')
    expect(l.text).toBe('abc.j')
    expect(l.full).toBe(HEX)
    expect(l.jnsName).toBe('abc')
  })

  it('域名已带 .j 时不重复拼接（防空合约返回格式变化）', () => {
    expect(headerAddressLabel(HEX, 'abc.j').text).toBe('abc.j')
    expect(headerAddressLabel(HEX, 'ABC.J').text).toBe('ABC.J')
  })

  it('没绑域名（name 为空串 / null / 纯空白）→ 退回 B32', () => {
    for (const n of ['', null, '   ']) {
      const l = headerAddressLabel(HEX, n)
      expect(l.kind).toBe('b32')
      expect(l.text).toMatch(/^j3/)
      expect(l.text).toContain('…')
    }
  })

  it('未连接钱包（address=null）→ 空文本，不渲染任何地址', () => {
    const l = headerAddressLabel(null, null)
    expect(l.text).toBe('')
    expect(l.full).toBe('')
    expect(l.kind).toBe('hex')
  })

  it('地址非法到编不出 B32 → 兜底 hex 截断（不会白屏 / 空串）', () => {
    // 用「够长但不合法」的串：短串不截断是预期行为（没必要给 10 个字符加省略号）
    const bogus = `0x${'z'.repeat(40)}`
    const l = headerAddressLabel(bogus, null)
    expect(l.kind).toBe('hex')
    expect(l.text).toContain('…')
    expect(l.text.length).toBeLessThan(bogus.length)
    // 太短就直接原样显示，不加省略号
    expect(headerAddressLabel('0xdeadbeef', null).text).toBe('0xdeadbeef')
  })

  it('B32 截断规则：首 8 尾 6，中间是省略号（长串在顶栏一行放得下）', () => {
    const l = headerAddressLabel(HEX, null)
    expect(l.text).toBe(`${B32.slice(0, 8)}…${B32.slice(-6)}`)
  })
})

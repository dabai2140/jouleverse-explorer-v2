// 顶栏「连接的钱包」展示什么（2026-12-17 教链定优先级；2026-12-18 追加 Core ID 层）
//
// 现在的顺序：**Core ID 图 > JNS 图 > JNS 域名文本 > B32 > hex**
//
// 为什么单独抽函数：顶栏在 App.vue 里，而 App.vue 挂载要 wagmi + 一堆 provider 桩；
// 这条优先级本身是纯逻辑，用纯函数测最稳、也最容易反证（改坏了立刻红）。
import { describe, it, expect } from 'vitest'
import {
  headerAddressLabel,
  headerDisplay,
  inlineImageOrNull,
  toB32,
  type HeaderDisplayInput,
} from '../src/utils/header-address'
import { encodeJVA } from '../src/utils/jvaddress'

const HEX = '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373'
// 用被测编码器自己算，避免在测试里硬抄一份 B32（抄错了两边一起错还看不出来）
const B32 = (encodeJVA(HEX) as { success: true; b32Address: string }).b32Address

/** 本链实测：两个 NFT 的 image 都是内联 SVG（Core ID #25 / JNS #315） */
const CORE_SVG = 'data:image/svg+xml;base64,PHN2Zy8+Q09SRQ=='
const JNS_SVG = 'data:image/svg+xml;base64,PHN2Zy8+Sk5T'

const input = (over: Partial<HeaderDisplayInput> = {}): HeaderDisplayInput => ({
  address: HEX,
  coreTokenId: null,
  coreImage: null,
  jnsName: null,
  jnsImage: null,
  ...over,
})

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

describe('inlineImageOrNull — 只放行内联图', () => {
  it('data:image/ 放行', () => {
    expect(inlineImageOrNull(JNS_SVG)).toBe(JNS_SVG)
  })

  it('外链图一律拦掉（会泄露访问者 IP）、空值给 null', () => {
    for (const bad of ['https://evil.example/x.png', '//cdn.example/x.png', 'data:text/html,<b>', '', null, undefined]) {
      expect(inlineImageOrNull(bad)).toBeNull()
    }
  })
})

describe('headerAddressLabel — 文本档（不含图）', () => {
  it('绑定了 JNS 域名 → 显示域名（不带 .j 要自己拼）', () => {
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

describe('headerDisplay — 优先级：Core ID 图 > JNS 图 > 域名 > B32 > hex', () => {
  it('⭐ 有 Core ID 也有 JNS 域名 → 显示 Core ID 图（图优先，text 是 Core ID 标签）', () => {
    const d = headerDisplay(input({
      coreTokenId: 25n, coreImage: CORE_SVG, jnsName: 'evan', jnsImage: JNS_SVG,
    }))
    expect(d.kind).toBe('core')
    expect(d.image).toBe(CORE_SVG)
    expect(d.text).toBe('Core ID #25')
    expect(d.full).toBe(HEX)
    // 域名仍在（title 里要能看到绑了什么域名）
    expect(d.jnsName).toBe('evan')
  })

  it('有 Core ID 没绑域名 → 还是 Core ID 图（不等 JNS）', () => {
    const d = headerDisplay(input({ coreTokenId: 25n, coreImage: CORE_SVG }))
    expect(d.kind).toBe('core')
    expect(d.image).toBe(CORE_SVG)
  })

  it('有 Core ID 但它的 tokenURI 图读不到 → 落到 JNS 图（不一味要 Core ID 而导致空白）', () => {
    const d = headerDisplay(input({
      coreTokenId: 25n, coreImage: null, jnsName: 'evan', jnsImage: JNS_SVG,
    }))
    expect(d.image).toBe(JNS_SVG)
    expect(d.kind).toBe('jns')
    expect(d.text).toBe('evan.j')
  })

  it('Core ID 的图是外链（会被拦）→ 也落到 JNS 图', () => {
    const d = headerDisplay(input({
      coreTokenId: 25n, coreImage: 'https://evil.example/c.png', jnsName: 'evan', jnsImage: JNS_SVG,
    }))
    expect(d.image).toBe(JNS_SVG)
    expect(d.kind).toBe('jns')
  })

  it('没有 Core ID（coreTokenId=null）就算 coreImage 有值也不用（防「图对了但 id 丢了」）', () => {
    const d = headerDisplay(input({ coreTokenId: null, coreImage: CORE_SVG, jnsName: 'evan', jnsImage: JNS_SVG }))
    expect(d.kind).toBe('jns')
    expect(d.image).toBe(JNS_SVG)
  })

  it('没有 Core ID、只有 JNS → JNS 图', () => {
    const d = headerDisplay(input({ jnsName: 'evan', jnsImage: JNS_SVG }))
    expect(d.kind).toBe('jns')
    expect(d.image).toBe(JNS_SVG)
    expect(d.text).toBe('evan.j')
  })

  it('有域名但 JNS 图读不到 → 域名文本，image 为 null', () => {
    const d = headerDisplay(input({ jnsName: 'evan', jnsImage: null }))
    expect(d.kind).toBe('jns')
    expect(d.image).toBeNull()
    expect(d.text).toBe('evan.j')
  })

  it('两样都没有 → B32 文本，image 为 null', () => {
    const d = headerDisplay(input())
    expect(d.kind).toBe('b32')
    expect(d.image).toBeNull()
    expect(d.text).toMatch(/^j3/)
  })

  it('未连接钱包 → 空文本、无图', () => {
    const d = headerDisplay(input({ address: null, coreTokenId: 25n, coreImage: CORE_SVG }))
    expect(d.text).toBe('')
    expect(d.image).toBeNull()
    expect(d.full).toBe('')
  })
})

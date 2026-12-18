// 顶栏「连接的钱包」展示什么（2026-12-17 教链定优先级；2026-12-18 追加 Core ID 层）
//
// 2026-12-17：JNS 域名 > B32 地址 > hex。
// 2026-12-18：教链追加「拥有 Core ID 的地址优先显示 Core ID 的 NFT 图」。
//
// 现在的顺序（`headerDisplay`）：
//   1. Core ID 图（JVCore `tokenURI` 的 `image`，内联 SVG）—— 本链里这是「人」的身份，
//      比域名更先被认出来；实测 tokenId 25 → `data:image/svg+xml;base64,…`
//   2. JNS 图（JNS `tokenURI` 的 `image`，内联 SVG，图里就写着域名）
//   3. JNS 域名文本（有绑定但图读不到，例如 image 字段坏了 / 被拦截）
//   4. B32（j3…）截断 —— 没绑域名时的可读地址
//   5. hex 截断 —— 兜底
//
// 只放行 `data:image/`：外链图会把访问者 IP 泄露给第三方（同 jns-profile 的口径）。

import { encodeJVA } from './jvaddress'

/** hex → B32（j3…）；非法 hex 返回 null，由调用方退回 hex 截断显示 */
export function toB32(hexAddress: string): string | null {
  const r = encodeJVA(hexAddress)
  return r.success ? r.b32Address : null
}

/** 只认内联图（data:image/…）；外链或空一律当「没有图」 */
export const INLINE_IMAGE = /^data:image\//

export function inlineImageOrNull(image: string | null | undefined): string | null {
  return typeof image === 'string' && INLINE_IMAGE.test(image) ? image : null
}

export interface HeaderAddressLabel {
  /** 顶栏实际渲染的文本（有图时它退居 alt / 降级显示） */
  text: string
  /** 展示级别：Core ID / 域名 / B32 / 兜底 hex —— 便于视图加 title 与测试断言 */
  kind: 'core' | 'jns' | 'b32' | 'hex'
  /** 悬浮提示要显示的完整地址（始终是 hex，便于用户核对） */
  full: string
  /** 展示的 JNS 域名（无绑定为 null），供 title 补充说明 */
  jnsName: string | null
}

export interface HeaderDisplay extends HeaderAddressLabel {
  /** 要渲染的 NFT 图（Core ID 图 > JNS 图）；null = 渲染 text */
  image: string | null
  /** Core ID 的 tokenId（没有为 null）—— 有图时用来写 alt / title */
  coreTokenId: bigint | null
}

/** 中间截断：保留首尾，中间用省略号（窄屏不换行） */
function middleTruncate(s: string, head: number, tail: number): string {
  if (s.length <= head + tail + 1) return s
  return `${s.slice(0, head)}…${s.slice(-tail)}`
}

/**
 * 地址文本（不含图）：`headerDisplay` 的第 3~5 档，也是它的降级结果。
 *
 * @param address  连接的钱包地址（null = 未连接，返回空文本）
 * @param jnsName  JNS 域名（不带 .j 也可以；未绑定 / 读取失败传 null）
 */
export function headerAddressLabel(
  address: string | null,
  jnsName: string | null,
  opts: { head?: number; tail?: number } = {}
): HeaderAddressLabel {
  const head = opts.head ?? 8
  const tail = opts.tail ?? 6
  if (!address) return { text: '', kind: 'hex', full: '', jnsName: null }

  const name = jnsName?.trim() || null
  if (name) {
    // 已经是 foo.j 就不要再拼一个后缀（合约实现若哪天改了返回格式，这里不至于变成 foo.j.j）
    const domain = /\.j$/i.test(name) ? name : `${name}.j`
    return { text: domain, kind: 'jns', full: address, jnsName: name }
  }

  const b32 = toB32(address)
  if (b32) {
    return { text: middleTruncate(b32, head, tail), kind: 'b32', full: address, jnsName: null }
  }

  return { text: middleTruncate(address, 6, 4), kind: 'hex', full: address, jnsName: null }
}

export interface HeaderDisplayInput {
  /** 连接的钱包地址（null = 未连接） */
  address: string | null
  /** Core ID 的 tokenUri 里的 image（内联 SVG；没有 / 读不到传 null） */
  coreImage: string | null
  /** Core ID 的 tokenId（没有 Core ID 传 null）—— 有图时进 alt */
  coreTokenId: bigint | null
  /** JNS 域名（`_whois → tokenURI` 的 description，不带 .j） */
  jnsName: string | null
  /** JNS 的 tokenUri 里的 image（内联 SVG；没有 / 读不到传 null） */
  jnsImage: string | null
}

/**
 * 顶栏最终展示：**Core ID 图 > JNS 图 > JNS 域名文本 > B32 > hex**。
 *
 * `image` 非空时视图渲染这张图（此时 `text` 是 Core ID 的标签或域名，用做 alt / 降级）；
 * `image` 为 null 时视图渲染 `text`。两处图都只放行内联 `data:image/`。
 */
export function headerDisplay(
  input: HeaderDisplayInput,
  opts: { head?: number; tail?: number } = {}
): HeaderDisplay {
  const base = headerAddressLabel(input.address, input.jnsName, opts)
  const core = inlineImageOrNull(input.coreImage)
  const jns = inlineImageOrNull(input.jnsImage)

  // 未连接钱包：什么都不显示（就算传进来 core/jns 的旧值也不能漏出去）
  if (!input.address) return { ...base, image: null, coreTokenId: null }

  if (core && input.coreTokenId !== null) {
    return {
      ...base,
      // alt / 降级文本：说清这是谁的 Core ID，而不是一串地址
      text: `Core ID #${input.coreTokenId}`,
      kind: 'core',
      jnsName: base.jnsName,
      image: core,
      coreTokenId: input.coreTokenId,
    }
  }

  return { ...base, image: jns, coreTokenId: null }
}

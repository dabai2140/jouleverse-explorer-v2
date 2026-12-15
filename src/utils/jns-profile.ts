// 地址页的 JNS 身份条（v1 `addressInfo.html:3-12` + `getAddressNS()`）
//
// v1 地址页顶部在地址名下会渲染一行身份信息：
//   <img height=32 src="{{jns_info.image}}">
//   <p>{{jns_info.description}} <small>查看该DID数字身份的资料</small></p>
// 其中 `jns_info` 来自 `getAddressNS()`：
//   `_whois(address)` → tokenId → `tokenURI(tokenId)` → `parseTokenURI()`。
// 所以这一条的目标地址与「域名 → 地址」方向（getNSAddress）是**反着**的：
// 这里是用地址反查它绑定的域名。
//
// 判据要点（都是 v1 里真实存在的坑，逐条对上）：
//   1. `_whois(address) === 0` 是「这个地址没有域名」，**不是错误** —— 不渲染身份条。
//   2. `description` 才是域名（链上实现里 `description = "<name>.j"`），
//      `name` 是 "JNS #72" 这种编号。v1 直接把 description 当域名显示，
//      这里沿用：有 description 用 description，没有才退回 name（否则身份条上是「JNS #72」）。
//   3. image 可能是 data:image 内联 SVG；非 data:image 的外链图一律拦掉
//      （与 CoreAssetsPanel 的 jnsdaov 图同一口径：外链会把访问者 IP 泄露给第三方）。
//   4. tokenURI 坏掉（不是 base64 JSON / JSON 解析失败）→ 返回 null，
//      由视图「不显示这一条」，不要渲染半截（半截会让用户以为域名坏了）。

import { parseTokenURI } from './nftMetadata'

export interface JnsProfile {
  /** 链上 `name`（形如 `JNS #72`） */
  tokenName: string | null
  /** 域名（`description`，形如 `abc.j`）；缺失时退回 tokenName */
  display: string
  /** 内联图（data:image/）；非内联或缺失为 null */
  image: string | null
  /** DID 页路由；display 不是 `.j` 时为 null（不渲染链接，不要给一个死链） */
  didPath: string | null
}

/** tokenURI 里的图只放行 data:image 内联图（拦截外链，避免泄露访问者 IP） */
const INLINE_IMAGE = /^data:image\//

/**
 * 把「地址 → 域名」的粗读结果拼成身份条所需字段。
 *
 * @param tokenUri 链上 `tokenURI(tokenId)` 的原始字符串；读不到时传 null
 */
export function buildJnsProfile(tokenUri: string | null): JnsProfile | null {
  if (!tokenUri) return null
  const meta = parseTokenURI(tokenUri)
  if (!meta) return null
  const tokenName = typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : null
  const desc = typeof meta.description === 'string' && meta.description.trim() ? meta.description.trim() : null
  const display = desc ?? tokenName
  if (!display) return null
  const image = typeof meta.image === 'string' && INLINE_IMAGE.test(meta.image) ? meta.image : null
  return { tokenName, display, image, didPath: didPathOf(display) }
}

/**
 * DID 页路径。`display` 就是 `<name>.j`，直接拼；`encode` 走 caller（router 会双向解码）。
 */
export function didPathOf(display: string): string | null {
  const d = display.trim()
  if (!d || !/\.j$/i.test(d)) return null
  return `/did/${d}`
}

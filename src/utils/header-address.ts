// 顶栏「连接的钱包」地址展示（2026-12-17 教链要求）
//
// 原来顶栏显示的是截断的 hex 地址（`0x1234...abcd`）。两处不满：
//   1. hex 在 Jouleverse 里是底层表示，用户日常认的是 j3 开头的 B32 地址；
//   2. 绑定了 JNS 域名的地址，直接显示域名最好认。
//
// 所以优先级：**JNS 域名 > B32 地址**，hex 只留在 title 里（悬浮可见）。
//
// 说明：`jnsName` 是 JNS 合约 `addr2name(address)` 的返回值，**不带 `.j` 后缀**
// （地址详情页也是自己拼 `.j`，见 AddressDetail.vue 的 `{{ jnsName }}.j`）。

import { encodeJVA } from './jvaddress'

/** hex → B32（j3…）；非法 hex 返回 null，由调用方退回 hex 截断显示 */
export function toB32(hexAddress: string): string | null {
  const r = encodeJVA(hexAddress)
  return r.success ? r.b32Address : null
}

export interface HeaderAddressLabel {
  /** 顶栏实际渲染的文本 */
  text: string
  /** 展示级别：域名 / B32 / 兜底 hex —— 便于视图加 title 与测试断言 */
  kind: 'jns' | 'b32' | 'hex'
  /** 悬浮提示要显示的完整地址（始终是 hex，便于用户核对） */
  full: string
  /** 展示的 JNS 域名（无绑定为 null），供 title 补充说明 */
  jnsName: string | null
}

/** 中间截断：保留首尾，中间用省略号（窄屏不换行） */
function middleTruncate(s: string, head: number, tail: number): string {
  if (s.length <= head + tail + 1) return s
  return `${s.slice(0, head)}…${s.slice(-tail)}`
}

/**
 * 决定顶栏那串地址文本。
 *
 * @param address  连接的钱包地址（null = 未连接，返回空文本）
 * @param jnsName  addr2name 的返回值（未绑定 / 读取失败传 null）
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

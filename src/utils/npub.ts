import { bech32 } from '@scure/base'

/** npub payload 固定 32 字节 */
const NOSTR_PUBKEY_BYTES = 32

/**
 * 32 字节 hex → npub 字符串。
 *
 * @param hex 形如 `6fdc0877…`（可带 0x 前缀、大小写均可）
 * @returns `npub1…`；输入不是恰好 32 字节的合法 hex 时返回 null
 */
export function hexToNpub(hex: string): string | null {
  if (typeof hex !== 'string') return null
  const bare = hex.trim().replace(/^0x/i, '')
  // 必须是纯 hex 且长度恰好 64 字符（= 32 字节）
  if (!/^[0-9a-fA-F]+$/.test(bare)) return null
  if (bare.length !== NOSTR_PUBKEY_BYTES * 2) return null
  const bytes = new Uint8Array(NOSTR_PUBKEY_BYTES)
  for (let i = 0; i < NOSTR_PUBKEY_BYTES; i++) {
    bytes[i] = parseInt(bare.slice(i * 2, i * 2 + 2), 16)
  }
  return bech32.encode('npub', bech32.toWords(bytes))
}

/**
 * 从 tokenURI 解出的 metadata 对象里取 npub。
 * 字段缺失、类型不对、长度不对统一返回 null（UI 不渲染 npub 行）。
 */
export function npubFromMetadata(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null
  const hex = (meta as { hex?: unknown }).hex
  if (typeof hex !== 'string') return null
  return hexToNpub(hex)
}

/**
 * npub 字符串 → `0x` 前缀的 32 字节 hex（填进 `register(bytes32)`）。
 *
 * 依据 v1 `addressInfoController.js:66-107`（`$scope.register`）：
 *   `bech32.fromWords(bech32.decode(npubkey).words)` → `'0x' + bytesToHex(bytes)`
 *   然后 `jnsdaov_contract.methods.register(hexkey).estimateGas(...)` → `.send(...)`
 *
 * ⚠️ 校验必须严格，**不能**「解出来几个字节就用几个字节」——`register` 收的是定长
 * `bytes32`，字节数不足/超出时 viem 会直接拒编码（或更糟：补零成另一个公钥）。
 * 而 nor 客户端的公钥就是「谁」：错一位即指向别人的身份。所以这里：
 *   1. 前缀必须是 `npub`（`nsec` 是私钥——绝不能把一个私钥当公钥登记上链）；
 *   2. 解出的 payload 必须恰好 32 字节；
 *   3. 结果统一小写，便于与链上 `i2hex`（小写）返回值做等值比较。
 *
 * @returns `0x…`（64 个 hex 字符）；不合法一律 null（由调用方给出错误文案）
 */
export function npubToHex(npub: string): string | null {
  if (typeof npub !== 'string') return null
  const trimmed = npub.trim()
  if (!trimmed) return null
  let decoded: { prefix: string; words: number[] }
  try {
    decoded = bech32.decode(trimmed as `${string}1${string}`, 90)
  } catch {
    return null
  }
  if (decoded.prefix !== 'npub') return null
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(bech32.fromWords(decoded.words))
  } catch {
    return null
  }
  if (bytes.length !== NOSTR_PUBKEY_BYTES) return null
  let hex = ''
  for (const b of bytes) hex += b.toString(16).padStart(2, '0')
  return `0x${hex}`
}

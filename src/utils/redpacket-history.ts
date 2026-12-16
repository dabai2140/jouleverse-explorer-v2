// 「刚刚创建过的红包」本地缓存（v1 redpacketInfoController.js:111-115 / 225-231 对等）
//
// v1 在 localStorage 里存三样：TotalRedPackets / RedPacket<i>Id / RedPacket<i>Amount /
// RedPacket<i>Quantity，创建页底部列出来（myRedPacketList）。这是**纯本地**的便利功能：
// 链上没有「我发过哪些红包」的索引（合约无事件），刷新页面就没法回看自己刚建的红包。
//
// 与 v1 的差异（都是「更好」方向，不改语义）：
//   1. v1 的 key 逐个平铺在 localStorage（RedPacket0Id…），这里存一个 JSON 数组，
//      坏数据不会污染多个 key，也便于加「最多留 50 条」的上限（v1 无上限）。
//   2. v1 每条只有 id/amount/quantity，这里多存 createdAt，列表按时间倒序、可显示时间。
//
// ⚠️ 只读本机数据，不参与任何链上判断；写失败（隐私模式/配额）静默降级，不影响创建。

const STORAGE_KEY = 'jv2.redpacket.history'
/** 最多保留条数（防止 localStorage 无限增长） */
export const MAX_HISTORY = 50

export interface RedPacketHistoryEntry {
  /** 32 字节 hex（0x 开头），与路由 /redpacket/:packetId 同一格式 */
  id: string
  /** 创建时用户输入的 WJ 总额（字符串，原样保留，避免精度损失） */
  amount: string
  /** 创建时用户输入的个数（字符串） */
  quantity: string
  /** 创建时间戳（毫秒） */
  createdAt: number
}

function isEntry(v: unknown): v is RedPacketHistoryEntry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  return typeof e.id === 'string' && e.id.length > 0
    && typeof e.amount === 'string'
    && typeof e.quantity === 'string'
    && typeof e.createdAt === 'number'
}

/** 读全部记录（新→旧）。读不出来 / 数据损坏 → 空数组，绝不抛。 */
export function loadHistory(storage: Pick<Storage, 'getItem'> | null | undefined): RedPacketHistoryEntry[] {
  if (!storage) return []
  let raw: string | null = null
  try {
    raw = storage.getItem(STORAGE_KEY)
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isEntry).sort((a, b) => b.createdAt - a.createdAt)
  } catch {
    return []
  }
}

/** 追加一条（同 id 先去重，最长留 MAX_HISTORY）。返回写入后的列表。写失败返回原列表。 */
export function appendHistory(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  entry: RedPacketHistoryEntry,
): RedPacketHistoryEntry[] {
  const prev = loadHistory(storage)
  const next = [entry, ...prev.filter(e => e.id.toLowerCase() !== entry.id.toLowerCase())]
    .slice(0, MAX_HISTORY)
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 配额满 / 隐私模式：静默降级（功能只是便利，不该拦住创建）
    }
  }
  return next
}

/** 清空历史 */
export function clearHistory(storage: Pick<Storage, 'removeItem'> | null | undefined): void {
  if (!storage) return
  try {
    storage.removeItem(STORAGE_KEY)
  } catch {
    // 同上，静默
  }
}

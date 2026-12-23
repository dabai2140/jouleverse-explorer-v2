/**
 * 写操作前的链校验（chain guard）。
 *
 * 背景：本仓库的钱包写入点共 14 处，其中 11 处先 `switchChain(…, { chainId: 3666 })`
 * 再 `writeContract`，另有 3 处**直接 writeContract**（`ContractTool.vue`、
 * `CustomAbi.vue` 的 `sendWrite`、`CoreAssetsPanel.vue` 的 npub 登记）。
 *
 * 为什么这不是「小瑕疵」：wagmi 的 `writeContract` 走 `getConnectorClient({ assertChainId: false })`，
 * **不会校验钱包当前链，也不会替用户切链**。钱包停在别的链（以太坊主网 / BSC）时，
 * 交易会被签到那条链的同一个地址上——界面显示「已提交」，Jouleverse 上什么也没发生。
 * 这与 `utils/add-chain.ts` 头注释 ② 记的是同一类错：「不报错、症状延迟」最难被用户发现。
 *
 * 设计：
 *   · 纯逻辑 `ensureChainOn(deps, target)` 不碰 wagmi / Vue，便于离线用例覆盖；
 *   · `ensureJouleverseChain(wagmiConfig)` 是 wagmi 绑定：**当前链从 connector 读**，
 *     不读 `config.state.chainId`（那是 wagmi 缓存，可能落后于钱包真实状态）；
 *   · 切链**成功后必须回读**——`wallet_switchEthereumChain` resolve 却没换链的移动端实现不罕见
 *     （见 `utils/add-chain.ts` ①②）。回读读不出来时才信任 resolve。
 */

export const JOULEVERSE_CHAIN_ID = 3666

/** EIP-1193 用户拒绝 */
const USER_REJECTED = 4001

export interface ChainGuardDeps {
  /** 读钱包当前链 ID（读失败就抛，guard 按「读不出」处理） */
  getChainId: () => Promise<number>
  /** 请求钱包切到目标链（失败就抛） */
  switchChain: (chainId: number) => Promise<unknown>
}

export type ChainGuardResult =
  | { ok: true; switched: boolean }
  | { ok: false; reason: 'user-rejected' }
  | { ok: false; reason: 'wrong-chain'; actualChainId: number }
  | { ok: false; reason: 'switch-failed'; message: string }

function errorCode(e: unknown): number | undefined {
  if (typeof e === 'object' && e !== null && 'code' in e) {
    const code = (e as { code?: unknown }).code
    if (typeof code === 'number') return code
  }
  return undefined
}

/**
 * 确保钱包在 target 链上。
 *
 * 三种结局必须能区分（视图文案不同）：
 *   · 本来就在 → `{ ok: true, switched: false }`
 *   · 切了且回读确认 → `{ ok: true, switched: true }`
 *   · 用户取消 / 切完仍在别的链 / 切链报错 → ok:false 且 reason 各不相同
 */
export async function ensureChainOn(
  deps: ChainGuardDeps,
  target: number = JOULEVERSE_CHAIN_ID,
): Promise<ChainGuardResult> {
  let before: number | null = null
  try {
    before = await deps.getChainId()
  } catch {
    before = null // 读不出当前链（钱包未解锁等）：仍试着切一次，由钱包裁决
  }
  if (before === target) return { ok: true, switched: false }

  try {
    await deps.switchChain(target)
  } catch (e) {
    if (errorCode(e) === USER_REJECTED) return { ok: false, reason: 'user-rejected' }
    return { ok: false, reason: 'switch-failed', message: e instanceof Error ? e.message : String(e) }
  }

  let after: number | null = null
  try {
    after = await deps.getChainId()
  } catch {
    after = null
  }
  if (after !== null && after !== target) return { ok: false, reason: 'wrong-chain', actualChainId: after }
  return { ok: true, switched: true }
}

/** 结局 → 用户文案（取消与失败不能混成同一句，否则用户以为是自己点错了） */
export function chainGuardMessage(r: ChainGuardResult): string {
  if (r.ok) return ''
  switch (r.reason) {
    case 'user-rejected':
      return '你在钱包里取消了切换网络，交易未发送'
    case 'wrong-chain':
      return `钱包仍在另一条网络（chainId=${r.actualChainId}），请手动切换到 Jouleverse（3666）后重试，交易未发送`
    case 'switch-failed':
      return `切换网络失败：${r.message}。请手动切换到 Jouleverse（3666）后重试，交易未发送`
  }
}

/** connector 上只需要这两个方法（不引入 wagmi 类型，便于假对象测试） */
interface ChainAwareConnector {
  getChainId?: () => Promise<number>
  switchChain?: (opts: { chainId: number }) => Promise<unknown>
}

interface WagmiConfigLike {
  state: {
    current: string | null
    connections: Map<string, { connector: ChainAwareConnector }>
  }
}

/**
 * wagmi 绑定：用传入的 config 做链校验。
 *
 * 当前链从 **connector.getChainId()** 读（真实 `eth_chainId`），
 * 而不是 `config.state.chainId`——后者是 wagmi 缓存，钱包手动换链时可能还没同步。
 * 读不到 connector 时退回 `getChainId(config)`（仍比不校验强）。
 */
export async function ensureJouleverseChain(wagmiConfig: unknown): Promise<ChainGuardResult> {
  const cfg = wagmiConfig as WagmiConfigLike
  const connection = cfg?.state?.connections?.get?.(cfg.state.current ?? '')
  const connector = connection?.connector
  const { getChainId, switchChain } = await import('wagmi/actions')
  return ensureChainOn({
    getChainId: async () => {
      if (connector?.getChainId) return Number(await connector.getChainId())
      return Number(await getChainId(wagmiConfig as never))
    },
    switchChain: async (chainId) => {
      // wagmi 的 switchChain 参数类型绑定 concretely 到字面量 3666（config 只有一条链），
      // 这里按参数传入的数值转发，类型断言只作用于这个调用边界
      await switchChain(wagmiConfig as never, { chainId: chainId as never })
    },
  })
}

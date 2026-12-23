// @vitest-environment node
// 写操作前链校验（chain-guard）用例。
//
// 守的形态：钱包停在别的链时，`writeContract` 不会报错也不会替用户切链——
// 交易会被签到那条链的同一个地址上，界面却显示「已提交」。
// 这类错「不报错、症状延迟」，只能靠写操作前强制校验 + 事后回读兜住。
//
// 判据刻意做窄：本文件只测纯逻辑（ensureChainOn / chainGuardMessage），
// 不测 wagmi 绑定（ensureJouleverseChain 只是转发，接线由视图 spec 断言）。
import { describe, expect, it, vi } from 'vitest'
import {
  ensureChainOn,
  chainGuardMessage,
  JOULEVERSE_CHAIN_ID,
  type ChainGuardDeps,
} from '../src/utils/chain-guard'

/**
 * 假依赖。`reads` 每次 getChainId 取一个（最后一个复用）；元素为 Error 时抛出。
 * `switchError` 非空 → switchChain 抛它。两者都记录调用顺序。
 */
function fakeDeps(opts: {
  reads: Array<number | Error>
  switchError?: unknown
}): { deps: ChainGuardDeps; calls: string[] } {
  const calls: string[] = []
  let i = 0
  const deps: ChainGuardDeps = {
    getChainId: vi.fn(async () => {
      calls.push('getChainId')
      const v = opts.reads[Math.min(i++, opts.reads.length - 1)]
      if (v instanceof Error) throw v
      return v
    }),
    switchChain: vi.fn(async () => {
      calls.push('switchChain')
      if (opts.switchError) throw opts.switchError
    }),
  }
  return { deps, calls }
}

describe('ensureChainOn — 本来就在目标链', () => {
  it('不发起切换，返回 ok + switched:false', async () => {
    const { deps, calls } = fakeDeps({ reads: [3666] })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: true, switched: false })
    expect(calls).toEqual(['getChainId'])
  })
})

describe('ensureChainOn — 需要切换', () => {
  it('在别的链：切一次，回读确认后 ok + switched:true', async () => {
    const { deps, calls } = fakeDeps({ reads: [1, 3666] })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: true, switched: true })
    expect(calls).toEqual(['getChainId', 'switchChain', 'getChainId'])
  })

  it('切了但回读仍在旧链 → wrong-chain，带实际 chainId（不能谎报成功）', async () => {
    const { deps } = fakeDeps({ reads: [1, 1] })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: false, reason: 'wrong-chain', actualChainId: 1 })
  })

  it('回读失败（抛错）时信任 resolve，不把「核不出来」当成失败', async () => {
    const { deps } = fakeDeps({ reads: [1, new Error('read fail')] })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: true, switched: true })
  })

  it('用户取消（4001）→ user-rejected，不继续写交易', async () => {
    const { deps } = fakeDeps({ reads: [1], switchError: { code: 4001 } })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: false, reason: 'user-rejected' })
  })

  it('切换报错（非 4001）→ switch-failed 且带原始 message', async () => {
    const { deps } = fakeDeps({ reads: [1], switchError: new Error('boom') })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: false, reason: 'switch-failed', message: 'boom' })
  })

  it('字符串码 "4001" 不算用户取消（不误判，避免把通道故障说成用户操作）', async () => {
    const { deps } = fakeDeps({ reads: [1], switchError: { code: '4001' } })
    const r = await ensureChainOn(deps, 3666)
    expect(r.ok).toBe(false)
    expect(r).toMatchObject({ reason: 'switch-failed' })
  })
})

describe('ensureChainOn — 读不出当前链', () => {
  it('读不出时仍尝试切一次；切成功且回读仍读不出 → 信任 resolve', async () => {
    const { deps, calls } = fakeDeps({
      reads: [new Error('locked'), new Error('locked')],
    })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: true, switched: true })
    expect(calls).toEqual(['getChainId', 'switchChain', 'getChainId'])
  })

  it('读不出且切换也失败 → switch-failed（不放行）', async () => {
    const { deps } = fakeDeps({
      reads: [new Error('locked')],
      switchError: new Error('no provider'),
    })
    const r = await ensureChainOn(deps, 3666)
    expect(r).toEqual({ ok: false, reason: 'switch-failed', message: 'no provider' })
  })
})

describe('chainGuardMessage — 文案必须区分结局', () => {
  it('成功无文案', () => {
    expect(chainGuardMessage({ ok: true, switched: true })).toBe('')
  })

  it('取消与失败不是同一句（不能把取消说成失败，也不能把失败说成取消）', () => {
    const rejected = chainGuardMessage({ ok: false, reason: 'user-rejected' })
    const failed = chainGuardMessage({ ok: false, reason: 'switch-failed', message: 'x' })
    expect(rejected).not.toBe(failed)
    expect(rejected).toContain('取消')
    expect(failed).toContain('失败')
  })

  it('wrong-chain 给出实际 chainId 与「交易未发送」', () => {
    const msg = chainGuardMessage({ ok: false, reason: 'wrong-chain', actualChainId: 56 })
    expect(msg).toContain('56')
    expect(msg).toContain('交易未发送')
  })

  it('任何失败文案都明说「交易未发送」（用户要知道钱没动）', () => {
    for (const r of [
      { ok: false, reason: 'user-rejected' } as const,
      { ok: false, reason: 'wrong-chain', actualChainId: 1 } as const,
      { ok: false, reason: 'switch-failed', message: 'x' } as const,
    ]) {
      expect(chainGuardMessage(r)).toContain('交易未发送')
    }
  })
})

describe('目标链常量', () => {
  it('默认目标链是 3666（与 config/chain.ts 同源，不得漂移）', () => {
    expect(JOULEVERSE_CHAIN_ID).toBe(3666)
  })
})

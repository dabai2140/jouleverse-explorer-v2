import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

/**
 * JnsMintPanel 视图层用例。
 *
 * 为什么必须补：这是 `tests/component-gate.spec.ts` 拦下来的四个未覆盖组件之一。
 * `jns-endorse.spec.ts` 已经测了 `validateMintName` 这个纯函数，
 * 但门禁的判据是「组件被 spec 直接 import」——纯函数被测不等于组件接线被测。
 *
 * 这里重点锁三件不想它悄悄坏的事：
 *   1. 名称格式不合法时**不得**发起任何链上写操作（只是提示，不是先发再报错）
 *   2. 合法名称 → claim(name)，且参数是**去掉 .j 后缀**的名字
 *   3. 用户取消（4001）与真实失败是两种文案，不能混成同一句「铸造失败」
 */

// ---- 钱包/链交互全部要可观测：这些是「发没发交易」的唯一证据 ----
const chain = vi.hoisted(() => ({
  writeContract: vi.fn(),
  switchChain: vi.fn(),
  // 写前链校验（utils/chain-guard）依赖这两个 action
  getChainId: vi.fn(),
}))

vi.mock('wagmi/actions', () => ({
  writeContract: chain.writeContract,
  switchChain: chain.switchChain,
  getChainId: chain.getChainId,
}))

vi.mock('../src/stores/wallet', () => ({ config: {} }))

import JnsMintPanel from '../src/components/JnsMintPanel.vue'

const mountPanel = () => mount(JnsMintPanel, { global: { stubs: { JvActionButton: false } } })

const typeName = async (w: ReturnType<typeof mountPanel>, value: string) => {
  const input = w.find('input.mint-input')
  await input.setValue(value)
}

const clickMint = async (w: ReturnType<typeof mountPanel>) => {
  const btn = w.find('button')
  await btn.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  chain.writeContract.mockReset()
  chain.switchChain.mockReset()
  chain.getChainId.mockReset()
  chain.writeContract.mockResolvedValue(
    '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
  )
  // 默认已在 Jouleverse 链：既有用例不该被链校验干扰（2026-12-23 起写前强制校验）
  chain.getChainId.mockResolvedValue(3666)
  chain.switchChain.mockResolvedValue(undefined)
})

describe('JnsMintPanel — 名称格式校验先于任何链上调用', () => {
  it.each([
    ['没有 .j 后缀', 'alice'],
    ['只有 .j', '.j'],
    ['含非法字符', 'ali ce.j'],
    ['下划线不被 v1 接受', 'a_b.j'],
  ])('%s → 不发交易，只提示错误', async (_label, value) => {
    const w = mountPanel()
    await typeName(w, value)
    await clickMint(w)

    expect(chain.writeContract).not.toHaveBeenCalled()
    expect(w.find('.mint-error').exists()).toBe(true)
    expect(w.find('.mint-ok').exists()).toBe(false)
  })
})

describe('JnsMintPanel — 合法名称走 claim', () => {
  it('中横线与数字都合法，且参数是不带 .j 的名字', async () => {
    const w = mountPanel()
    await typeName(w, 'my-name-01.j')
    await clickMint(w)

    expect(chain.writeContract).toHaveBeenCalledTimes(1)
    const [cfg, args] = chain.writeContract.mock.calls[0]
    expect(cfg).toBeTruthy()
    expect(args).toMatchObject({
      functionName: 'claim',
      args: ['my-name-01'],
    })
  })

  it('成功后清空输入并 emit(minted) —— 否则用户会重复点第二次', async () => {
    const w = mountPanel()
    await typeName(w, 'alice.j')
    await clickMint(w)

    expect(w.emitted('minted')).toHaveLength(1)
    expect((w.find('input.mint-input').element as HTMLInputElement).value).toBe('')
    expect(w.find('.mint-ok').text()).toContain('alice.j')
  })

  it('钱包在别的链 → 先切链，切成功并回读确认后才 claim', async () => {
    chain.getChainId.mockResolvedValueOnce(1).mockResolvedValueOnce(3666)
    const w = mountPanel()
    await typeName(w, 'bob.j')
    await clickMint(w)

    expect(chain.switchChain).toHaveBeenCalledTimes(1)
    expect(chain.writeContract).toHaveBeenCalledTimes(1)
  })

  it('钱包在别的链且切不过去 → 不铸造，提示里出现「交易未发送」', async () => {
    // 2026-12-23 改判：原用例写的是「切链失败不阻断铸造」——
    // 那是把 switchChain 的 catch {} 吞错当成特性。错链上写交易会被签到另一条链，
    // 必须阻断。反向验证：本用例在旧实现（catch {} 后照常 writeContract）下必失败。
    chain.getChainId.mockResolvedValue(1)
    chain.switchChain.mockRejectedValueOnce(new Error('no provider'))
    const w = mountPanel()
    await typeName(w, 'bob.j')
    await clickMint(w)

    expect(chain.writeContract).not.toHaveBeenCalled()
    expect(w.find('.mint-error').text()).toContain('交易未发送')
  })
})

describe('JnsMintPanel — 失败文案要能分辨', () => {
  it('4001 是「用户取消」，不是「铸造失败」', async () => {
    chain.writeContract.mockRejectedValue({ code: 4001 })
    const w = mountPanel()
    await typeName(w, 'carol.j')
    await clickMint(w)

    const err = w.find('.mint-error').text()
    expect(err).toContain('取消')
    expect(err).not.toContain('铸造失败')
  })

  it('其他错误给出可读原因，并保留原始 shortMessage', async () => {
    chain.writeContract.mockRejectedValue({ shortMessage: 'insufficient funds for gas' })
    const w = mountPanel()
    await typeName(w, 'dave.j')
    await clickMint(w)

    expect(w.find('.mint-error').text()).toContain('insufficient funds for gas')
  })

  it('失败后按钮恢复可点（submitting 必须复位，否则一次失败就卡死）', async () => {
    chain.writeContract.mockRejectedValue({ shortMessage: 'boom' })
    const w = mountPanel()
    await typeName(w, 'erin.j')
    await clickMint(w)

    // 失败后不作清理的话，第二次合法提交会被 :loading 卡住
    chain.writeContract.mockResolvedValue('0x' + '1'.repeat(64))
    await clickMint(w)
    expect(chain.writeContract).toHaveBeenCalledTimes(2)
  })
})

describe('JnsMintPanel — 空名不是「合法的空字符串」', () => {
  it('只留空格也不应发交易', async () => {
    const w = mountPanel()
    await typeName(w, '   ')
    await clickMint(w)
    expect(chain.writeContract).not.toHaveBeenCalled()
  })
})

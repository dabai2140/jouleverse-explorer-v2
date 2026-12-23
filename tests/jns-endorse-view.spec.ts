import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

/**
 * JnsEndorse 视图层用例。
 *
 * 补它的原因和 JnsMintPanel 一样：component-gate 要求组件被 spec 直接 import，
 * 而 `jns-endorse.spec.ts` 测的是 `parseEndorseAmount` / `canMintJns` 等纯函数。
 *
 * 这个组件里最值钱的一条是**转账目标必须是域名绑定地址，不是所有者**。
 * v1 的语义就是这样（所有者可以把域名绑到另一个钱包，打赏要进那个钱包），
 * 但代码里两个 props 长得一模一样，用 owner 顶替 boundAddress 不会有任何报错，
 * 只会安静地把钱打给错的人。用例以此为主线。
 */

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

const wallet = vi.hoisted(() => ({
  isConnected: true,
  address: '0x1111111111111111111111111111111111111111',
}))

vi.mock('../src/stores/wallet', () => ({
  config: {},
  useWalletStore: () => ({
    get isConnected() { return wallet.isConnected },
    get address() { return wallet.address },
  }),
}))

import JnsEndorse from '../src/components/JnsEndorse.vue'

const OWNER = '0x9999999999999999999999999999999999999999'
const BOUND = '0x2222222222222222222222222222222222222222'

const mountPanel = (props: Partial<Record<string, string>> = {}) =>
  mount(JnsEndorse, {
    props: { jnsId: 'alice.j', boundAddress: BOUND, owner: OWNER, ...props },
  })

const next = async (w: ReturnType<typeof mountPanel>) => {
  // 「下一步：确认」是 amount 步里最后一个 JvActionButton
  const btns = w.findAll('button')
  await btns[btns.length - 1].trigger('click')
  await flushPromises()
}

const confirm = async (w: ReturnType<typeof mountPanel>) => {
  const btns = w.findAll('button').filter(b => b.text().includes('确认打赏'))
  await btns[0].trigger('click')
  await flushPromises()
}

beforeEach(() => {
  chain.writeContract.mockReset()
  chain.switchChain.mockReset()
  chain.writeContract.mockResolvedValue('0x' + 'a'.repeat(64))
  chain.switchChain.mockResolvedValue(undefined)
  // 默认已在 Jouleverse 链：既有用例不该被链校验干扰（2026-12-23 起写前强制校验）
  chain.getChainId.mockResolvedValue(3666)
  wallet.isConnected = true
  wallet.address = '0x1111111111111111111111111111111111111111'
})

describe('JnsEndorse — 转账目标必须是绑定地址而不是 owner', () => {
  it('快选 5 WJ 后确认 → transfer 收方是 boundAddress', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '5 WJ')!.trigger('click')
    await next(w)
    await confirm(w)

    expect(chain.writeContract).toHaveBeenCalledTimes(1)
    const [, args] = chain.writeContract.mock.calls[0]
    expect(args.functionName).toBe('transfer')
    expect(args.args[0].toLowerCase()).toBe(BOUND)
    // 这条断言是本文件的理由：owner 与 boundAddress 不同，绝不能串
    expect(args.args[0].toLowerCase()).not.toBe(OWNER)
  })

  it('金额按 1e18 换算（5 WJ → 5e18 wei）', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '5 WJ')!.trigger('click')
    await next(w)
    await confirm(w)

    const [, args] = chain.writeContract.mock.calls[0]
    expect(args.args[1]).toBe(5000000000000000000n)
  })
})

describe('JnsEndorse — 入口可见性', () => {
  it('未绑定地址 → 不渲染金额区，只给原因', async () => {
    const w = mountPanel({ boundAddress: '' })
    expect(w.find('.endorse-body').exists()).toBe(false)
    expect(w.find('.endorse-off').text()).toContain('未绑定')
  })

  it('零地址等同于未绑定（v1 `boundAddressTag !== "未绑定"` 的等价判据）', async () => {
    const w = mountPanel({ boundAddress: '0x0000000000000000000000000000000000000000' })
    expect(w.find('.endorse-body').exists()).toBe(false)
  })

  it('钱包未连接 → 提示连接，且不给打赏入口', async () => {
    wallet.isConnected = false
    wallet.address = null as unknown as string
    const w = mountPanel()
    expect(w.find('.endorse-body').exists()).toBe(false)
    expect(w.find('.endorse-off').text()).toContain('连接钱包')
  })

  it('绑定地址就是自己 → 仍可打赏但给出提醒（不是禁用）', async () => {
    const w = mountPanel({ boundAddress: wallet.address })
    expect(w.find('.endorse-body').exists()).toBe(true)
    expect(w.find('.endorse-self').exists()).toBe(true)
  })
})

describe('JnsEndorse — 金额边界不越过确认页', () => {
  it.each([
    ['0', '0'],
    ['负数', '-1'],
    ['超过 100', '101'],
    ['非数字', 'abc'],
    ['空', ''],
  ])('%s → 停在金额页，不发交易', async (_label, value) => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '手动输入')!.trigger('click')
    await w.find('input.endorse-input').setValue(value)
    await next(w)

    expect(w.find('.endorse-form.confirm').exists()).toBe(false)
    expect(chain.writeContract).not.toHaveBeenCalled()
  })

  it('100 恰好允许（v1 文案写「小于100」但代码放行 100，以代码为准）', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '手动输入')!.trigger('click')
    await w.find('input.endorse-input').setValue('100')
    await next(w)
    expect(w.find('.endorse-form.confirm').exists()).toBe(true)
  })
})

describe('JnsEndorse — 确认页与失败处理', () => {
  it('确认页展示绑定地址与金额（用户看到的必须是真正要转去的地址）', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '10 WJ')!.trigger('click')
    await next(w)

    expect(w.find('.confirm-addr').text()).toBe(BOUND)
    expect(w.find('.confirm-amount').text()).toContain('10')
  })

  it('4001 → 「用户取消」，不是「打赏失败」', async () => {
    chain.writeContract.mockRejectedValue({ code: 4001 })
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '1 WJ')!.trigger('click')
    await next(w)
    await confirm(w)

    const err = w.find('.endorse-error').text()
    expect(err).toContain('取消')
    expect(err).not.toContain('打赏失败')
  })

  it('成功后回到金额页并清空输入（避免「再点一次就重复打赏」）', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '2 WJ')!.trigger('click')
    await next(w)
    await confirm(w)

    expect(w.find('.endorse-form.confirm').exists()).toBe(false)
    expect(w.find('.endorse-ok').text()).toContain('2 WJ')
    expect((w.find('input.endorse-input').exists()) ? w.find('input.endorse-input').element : null).toBeFalsy()
  })
})

describe('JnsEndorse — 换域名要重置状态', () => {
  it('从 alice.j 的确认页切到 bob.j → 回到金额页且金额清空', async () => {
    const w = mountPanel()
    await w.findAll('button').find(b => b.text() === '10 WJ')!.trigger('click')
    await next(w)
    expect(w.find('.endorse-form.confirm').exists()).toBe(true)

    await w.setProps({ jnsId: 'bob.j', boundAddress: '0x3333333333333333333333333333333333333333' })
    await flushPromises()

    expect(w.find('.endorse-form.confirm').exists()).toBe(false)
    // 带着上一个域名的 10 WJ 过去会让用户给 B 打错金额
    const confirmBtn = w.findAll('button').find(b => b.text().includes('下一步'))
    expect(confirmBtn!.attributes('disabled')).toBeDefined()
  })
})

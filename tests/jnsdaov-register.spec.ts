import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { ref } from 'vue'

/**
 * 地址页「登记 npub 公钥」入口（v1 addressInfo.html:100 的 `npub` 按钮）。
 *
 * 为什么补这条：v2 之前只把 JNSDAO V 徽章里的 hex 解成 npub **展示**，
 * 而 v1 还有一个**写**入口 —— `register(bytes32)`，首次调用会顺带 mint 一枚徽章
 * （public/contracts/jnsdao_v.sol:1392 `mint_or_update`）。
 * 路线图 P5-2 记的是「资产面板补 …JNSDAO V（含 npub）」，只覆盖了展示那一半。
 *
 * 这里要守的四件事：
 *   1. 只有「被查看地址 == 已连接钱包」才出现（v1 同款判定）；
 *   2. 非法 npub（含 nsec 私钥）**不得**发起任何链上调用；
 *   3. 合法 npub → register 的入参必须是 0x 前缀的 32 字节 hex；
 *   4. 入口不能只在「已有徽章」时才渲染 —— 否则第一次登记的人永远看不到按钮。
 *      （所以它必须落在 jnsdaov-detail 区块**外面**，本文件最后一条用例就锁这个。）
 */

const refs = vi.hoisted(() => ({
  balances: null as unknown as ReturnType<typeof ref<{ asset: Record<string, unknown>; value: bigint | null }[]>>,
  isLoading: null as unknown as ReturnType<typeof ref<boolean>>,
  error: null as unknown as ReturnType<typeof ref<string | null>>,
}))

vi.mock('../src/composables/useCoreAssets', () => ({
  useCoreAssets: () => ({
    balances: refs.balances,
    isLoading: refs.isLoading,
    error: refs.error,
    load: vi.fn(),
    getBalance: () => null,
  }),
}))
vi.mock('../src/composables/useNftEnumeration', () => ({
  useNftEnumeration: () => ({ items: [], loading: false, error: '', loadMore: vi.fn(), hasMore: false }),
}))

const chain = vi.hoisted(() => ({
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  // 写前链校验（utils/chain-guard）：默认「已在 3666」，切链不该被触发
  getChainId: vi.fn(),
  switchChain: vi.fn(),
}))
vi.mock('../src/stores/wallet', () => ({ config: {} }))

vi.mock('wagmi/actions', () => ({
  writeContract: chain.writeContract,
  waitForTransactionReceipt: chain.waitForTransactionReceipt,
  getChainId: chain.getChainId,
  switchChain: chain.switchChain,
}))

vi.mock('../src/utils/jns-holdings', () => ({ fetchJnsHoldingBatch: async () => [] }))
vi.mock('../src/utils/jnsdaov', () => ({
  parseJnsdaoVTokenUri: () => null,
  shouldQueryJnsdaoV: () => false,
}))
// 真实 i18n 会被组件调用；这里返回 key，断言只看有没有渲染与调用，不看文案。
const dict: Record<string, string> = {
  // chain-guard 文案（登记失败时 registerMsg 显示它）
  registerNpub: '登记 npub 公钥',
  registerNpubInvalid: 'INVALID',
  registerNpubEmpty: 'EMPTY',
  registerNpubSent: 'SENT',
  registerNpubDone: 'DONE',
  registerNpubPending: 'PENDING',
  registerNpubRejected: 'REJECTED',
  registerNpubFailed: 'FAILED',
}
vi.mock('../src/i18n', () => ({ t: (k: string) => dict[k] ?? k }))
vi.mock('../src/components/CryptoJunksWall.vue', () => ({
  default: { name: 'CryptoJunksWall', props: ['address'], template: '<div class="junk-wall-stub" />' },
}))

import CoreAssetsPanel from '../src/components/CoreAssetsPanel.vue'

const PAGE_ADDR = '0xabcdef0123456789abcdef0123456789abcdef01'
const REAL_NPUB = 'npub1dlwqsauewd56dekrnuxh8xukvg7pgeelwp39qah8ts5x28tmf7pqp5tcp3'
const REAL_HEX = '0x6fdc0877997369a6e6c39f0d739b96623c14673f70625076e75c28651d7b4f82'

let walletAddr: string | null = PAGE_ADDR

const mountPanel = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  })
  await router.push('/')
  const w = mount(CoreAssetsPanel, {
    props: { address: PAGE_ADDR, connectedAddress: walletAddr },
    global: { plugins: [router] },
  })
  await flushPromises()
  return w
}

const openForm = async (w: Awaited<ReturnType<typeof mountPanel>>) => {
  await w.find('.jnsdaov-register-btn').trigger('click')
}

beforeEach(() => {
  vi.clearAllMocks()
  walletAddr = PAGE_ADDR
  refs.isLoading = ref(false)
  refs.error = ref<string | null>(null)
  refs.balances = ref([])
  chain.writeContract.mockResolvedValue(`0x${'ab'.repeat(32)}`)
  chain.waitForTransactionReceipt.mockResolvedValue({ status: 'success' })
  // 默认已在 Jouleverse 链：既有用例不该被切链逻辑干扰
  chain.getChainId.mockResolvedValue(3666)
  chain.switchChain.mockResolvedValue(undefined)
})

describe('登记 npub 入口 — 可见性', () => {
  it('被查看地址 == 已连接钱包 → 出现入口', async () => {
    const w = await mountPanel()
    expect(w.find('.jnsdaov-register').exists()).toBe(true)
    expect(w.find('.jnsdaov-register-btn').text()).toBe('登记 npub 公钥')
  })

  it('大小写不同的同一地址仍算本人（checksum 与全小写都认）', async () => {
    // 同一地址的 checksum 写法：数字不变、字母换大小写
    walletAddr = '0xABCDEF0123456789abcdef0123456789ABCDEF01'
    const w = await mountPanel()
    expect(w.find('.jnsdaov-register').exists()).toBe(true)
  })

  it('未连接钱包 → 不出现', async () => {
    walletAddr = null
    const w = await mountPanel()
    expect(w.find('.jnsdaov-register').exists()).toBe(false)
  })

  it('看的是别人的地址 → 不出现（register 只能给自己登记，替别人做不到）', async () => {
    walletAddr = '0x2222222222222222222222222222222222222222'
    const w = await mountPanel()
    expect(w.find('.jnsdaov-register').exists()).toBe(false)
  })

  it('表单初始折叠，点按钮才展开', async () => {
    const w = await mountPanel()
    expect(w.find('.jnsdaov-register-input').exists()).toBe(false)
    await openForm(w)
    expect(w.find('.jnsdaov-register-input').exists()).toBe(true)
  })
})

describe('登记 npub 入口 — 校验先于链上调用', () => {
  it('空输入不发交易，给出 EMPTY 提示', async () => {
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-btn') // 保持引用
    const submit = w.find('.jnsdaov-register-form button')
    await submit.trigger('click')
    await flushPromises()
    expect(chain.writeContract).not.toHaveBeenCalled()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('EMPTY')
  })

  it.each([
    ['nsec 私钥（绝不能当公钥登记）', REAL_NPUB.replace(/^npub/, 'nsec')],
    ['乱码', 'not-a-npub'],
    ['裸 hex（用户可能直接贴 hex）', REAL_HEX],
    ['截断的 npub', REAL_NPUB.slice(0, 30)],
  ])('%s → 不发交易，提示 INVALID', async (_label, input) => {
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(input)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect(chain.writeContract).not.toHaveBeenCalled()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('INVALID')
    expect(w.find('.jnsdaov-register-msg').classes()).toContain('err')
  })
})

describe('登记 npub 入口 — 合法 npub 的上链参数', () => {
  it('合法 npub → register(bytes32)，参数是 0x 前缀的 32 字节 hex', async () => {
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()

    expect(chain.writeContract).toHaveBeenCalledTimes(1)
    const call = chain.writeContract.mock.calls[0][1] as {
      functionName: string
      args: string[]
      address: string
    }
    expect(call.functionName).toBe('register')
    expect(call.args).toEqual([REAL_HEX])
    // 目标必须是 JNSDAO V 合约本身，不是别的合约
    expect(call.address.toLowerCase()).toBe('0x9f57e77585e05ca7def98f3171f448fc8eb13a83')
  })

  it('前导/尾随空白被容忍（粘贴场景），仍登记同一个公钥', async () => {
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(`  ${REAL_NPUB}\n`)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect((chain.writeContract.mock.calls[0][1] as { args: string[] }).args).toEqual([REAL_HEX])
  })

  it('用户取消（4001）与其他失败的文案不同（不把取消说成失败）', async () => {
    chain.writeContract.mockRejectedValueOnce({ code: 4001 })
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('REJECTED')

    chain.writeContract.mockRejectedValueOnce(new Error('boom'))
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('FAILED')
  })

  it('回执超时不明说成功，提示「已广播但未确认」', async () => {
    chain.waitForTransactionReceipt.mockRejectedValueOnce(new Error('timeout'))
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('PENDING')
  })

  it('确认成功后清空输入框并给出 DONE', async () => {
    const w = await mountPanel()
    await openForm(w)
    const input = w.find('.jnsdaov-register-input')
    await input.setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()
    expect(w.find('.jnsdaov-register-msg').text()).toBe('DONE')
    expect((w.find('.jnsdaov-register-input').element as HTMLInputElement).value).toBe('')
  })
})

describe('登记 npub 入口 — 必须落在徽章区之外', () => {
  it('未持有徽章（余额 0 → 徽章区不渲染）时入口依然在', async () => {
    // shouldQueryJnsdaoV 被桩成 false：徽章区整块不渲染，正是「还没有徽章的新用户」
    const w = await mountPanel()
    expect(w.find('.jnsdaov-detail').exists()).toBe(false)
    expect(w.find('.jnsdaov-register').exists()).toBe(true)
  })
})


describe('登记 npub 入口 — 写前链校验（2026-12-23）', () => {
  it('钱包在别的链 → 不发 writeContract，提示里出现「交易未发送」', async () => {
    chain.getChainId.mockResolvedValue(1) // 切前在读别的链
    chain.switchChain.mockResolvedValue(undefined)
    // 回读仍是 1：模拟「resolve 了但没真切」
    chain.getChainId
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()

    expect(chain.writeContract).not.toHaveBeenCalled()
    expect(chain.switchChain).toHaveBeenCalledTimes(1)
    expect(w.find('.jnsdaov-register-msg').text()).toContain('交易未发送')
  })

  it('不在目标链但切链成功并回读确认 → 照常登记', async () => {
    chain.getChainId.mockResolvedValueOnce(1).mockResolvedValueOnce(3666)
    const w = await mountPanel()
    await openForm(w)
    await w.find('.jnsdaov-register-input').setValue(REAL_NPUB)
    await w.find('.jnsdaov-register-form button').trigger('click')
    await flushPromises()

    expect(chain.switchChain).toHaveBeenCalledTimes(1)
    expect(chain.writeContract).toHaveBeenCalledTimes(1)
    expect(w.find('.jnsdaov-register-msg').text()).toBe('DONE')
  })
})

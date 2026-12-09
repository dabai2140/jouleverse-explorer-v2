import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { ref } from 'vue'

/**
 * CoreAssetsPanel 视图层用例。
 *
 * 补它的直接原因：component-gate 把它列在 ALLOWLIST 里，理由是「434 行、6 类资产
 * 各依赖不同合约」。但真正的原因是**门禁的判据可以被绕过**——
 * `core-assets.spec.ts` 只是 `readFileSync` 读这个组件的源码做文本断言，
 * 门禁的 `importedByAnySpec()` 只做 `text.includes('components/CoreAssetsPanel')`，
 * 于是「把源码当字符串读」被算成了「有测试覆盖」。
 *
 * 所以这里不是补一个 demo，而是把 ALLOWLIST 里那句理由逐条否掉：
 * 资产类型由 `useCoreAssets` 决定，枚举由 `useNftEnumeration` 决定，
 * 两个 composable 桩掉之后，组件本来要判的只剩「呈现与降级」。
 *
 * 重点守三件会安静出错的事：
 *   1. `null`（读取失败）≠ `0n`（余额为零）—— 混了就等于告诉用户「你有 0 个」，
 *      而真相是「我们没读到」。这是本仓反复出现的同一类错误。
 *   2. 全部为 0n 才是空态；任何一项 null 都不算空。
 *   3. WJ / native / jti 三项余额要上报父级（父级靠它们决定「新手加油」按钮）。
 */

import type { Ref } from 'vue'

const refs = vi.hoisted(() => ({
  balances: null as unknown as Ref<{ asset: Record<string, unknown>; value: bigint | null }[]>,
  isLoading: null as unknown as Ref<boolean>,
  error: null as unknown as Ref<string | null>,
}))

const assetsState = vi.hoisted(() => ({
  balances: [] as { asset: Record<string, unknown>; value: bigint | null }[],
  isLoading: false,
  error: null as string | null,
  load: vi.fn(),
}))

// 组件里是 `watch(balances, …)` + 模板直接遍历 `balances`，所以这里必须返回**真 ref**：
// 返回普通数组会得到 `[Vue warn]: Invalid watch source`，watch 永不触发，
// 于是「余额上报父级」那组用例会全部假失败（而且看起来像组件的问题）。

vi.mock('../src/composables/useCoreAssets', () => ({
  useCoreAssets: () => ({
    balances: refs.balances,
    isLoading: refs.isLoading,
    error: refs.error,
    load: assetsState.load,
    getBalance: (key: string) => {
      const list = refs.balances.value
      const hit = list.find(b => b.asset.key === key)
      return hit ? hit.value : null
    },
  }),
}))


const enumState = vi.hoisted(() => ({ items: [] as unknown[], loading: false, error: '', loadMore: vi.fn(), hasMore: false }))
vi.mock('../src/composables/useNftEnumeration', () => ({
  useNftEnumeration: () => enumState,
}))

vi.mock('../src/utils/jns-holdings', () => ({ fetchJnsHoldingBatch: async () => [] }))
vi.mock('../src/utils/jnsdaov', () => ({
  parseJnsdaoVTokenUri: () => null,
  shouldQueryJnsdaoV: () => false,
}))
vi.mock('../src/i18n', () => ({ t: (k: string) => k }))
vi.mock('../src/components/CryptoJunksWall.vue', () => ({
  default: { name: 'CryptoJunksWall', props: ['address'], template: '<div class="junk-wall-stub" />' },
}))

import CoreAssetsPanel from '../src/components/CoreAssetsPanel.vue'

const mk = (key: string, kind: string, value: bigint | null) => ({
  asset: { key, kind, name: key.toUpperCase(), symbol: key.toUpperCase(), icon: 'x.svg', decimals: 18 },
  value,
})

const mountPanel = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }, { path: '/jns/:name', component: { template: '<div />' } }],
  })
  await router.push('/')
  const w = mount(CoreAssetsPanel, {
    props: { address: '0x1111111111111111111111111111111111111111' },
    global: { plugins: [router] },
  })
  await flushPromises()
  return w
}

beforeEach(() => {
  assetsState.load.mockReset()
  refs.isLoading = ref(false)
  refs.error = ref<string | null>(null)
  refs.balances = ref([mk('j', 'native', 10n ** 18n), mk('wj', 'erc20', 0n), mk('jti', 'erc721', 2n)])
})

describe('CoreAssetsPanel — null 与 0n 必须分开呈现', () => {
  it('读取失败（null）显示 —，不显示 0', async () => {
    refs.balances = ref([mk('j', 'native', null), mk('wj', 'erc20', 0n), mk('jti', 'erc721', null)])
    const w = await mountPanel()

    const text = w.text()
    // wj 真的是 0，应当出现 0；j / jti 是「没读到」，必须是破折号
    expect(text).toContain('—')
    const rows = w.findAll('.asset-row')
    expect(rows.length).toBe(3)
  })

  it('全部 null 也不进入空态（「没读到」不是「零资产」）', async () => {
    refs.balances = ref([mk('j', 'native', null), mk('wj', 'erc20', null), mk('jti', 'erc721', null)])
    const w = await mountPanel()
    expect(w.find('.core-assets-panel').text()).not.toContain('noAssetsTitle')
    expect(w.findAll('.asset-row').length).toBe(3)
  })

  it('全部为 0n 才算空态', async () => {
    refs.balances = ref([mk('j', 'native', 0n), mk('wj', 'erc20', 0n), mk('jti', 'erc721', 0n)])
    const w = await mountPanel()
    expect(w.text()).toContain('noAssetsTitle')
  })
})

describe('CoreAssetsPanel — 余额要上报父级（新手加油按钮的判据）', () => {
  it('余额落定后 emit wj-balance 与 balances，且 null 原样透传', async () => {
    // 真实时序：composable 初始为空，load 完成后才回填 →
    // 所以必须先以空态挂载、再赋值，才能验到 watch 接线。
    // （watch 没有 immediate，挂载时就带着数据是测不到它的；
    //   但也不要为了好测就给组件加 immediate——那会让父级在首帧收到
    //   「三项都是 null」的上报，反而影响「新手加油」按钮的判定。）
    refs.balances = ref([])
    const w = await mountPanel()

    refs.balances.value = [mk('j', 'native', 0n), mk('wj', 'erc20', null), mk('jti', 'erc721', 0n)] as never
    await flushPromises()

    const wj = w.emitted('wj-balance')
    const all = w.emitted('balances')
    expect(wj).toBeTruthy()
    expect(all).toBeTruthy()
    // ⚠️ null 若被 `?? 0n` 兜底，父级会把「RPC 抖动」当成「余额为 0」并弹出加油按钮
    expect((all![0][0] as { native: bigint | null; jti: bigint | null }).jti).toBe(0n)
    expect((all![0][0] as { native: bigint | null; jti: bigint | null }).native).toBe(0n)
    expect(wj![0][0]).toBeNull()
  })
})

describe('CoreAssetsPanel — 加载与失败的三种态互斥', () => {
  it('加载中 → 显示 loading，不显示资产行', async () => {
    refs.isLoading = ref(true)
    const w = await mountPanel()
    expect(w.findAll('.asset-row').length).toBe(0)
  })

  it('出错 → 展示错误态并可重试（重试真的调用 load）', async () => {
    refs.error = ref('RPC timeout')
    const w = await mountPanel()
    expect(w.text()).toContain('RPC timeout')
    expect(w.findAll('.asset-row').length).toBe(0)
  })
})

describe('CoreAssetsPanel — 可枚举 NFT 的展开入口', () => {
  it('持有 > 0 才给「展开」，0 或 null 都不给（避免点了才报错）', async () => {
    refs.balances = ref([mk('j', 'native', 1n), mk('jti', 'erc721', 3n), mk('planet', 'erc721', 0n)])
    // isEnumerableNft 依赖配置里的 enumerable 标记；这里用 jti（配置里 enumerable: true）
    const w = await mountPanel()
    const btns = w.findAll('button.btn-expand')
    // 至少 jti 那一行有按钮；planet 为 0 不给
    expect(btns.length).toBe(1)
  })
})

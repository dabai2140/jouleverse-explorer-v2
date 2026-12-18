// 顶栏地址的**接线**测试（2026-12-17）。
//
// header-address.spec.ts 只能证明「优先级函数对」，证明不了「App.vue 真的用了它、
// 且真的去查了链」。这里挂载 App，桩掉钱包 store 与 publicClient，
// 断言连上钱包后顶栏真的显示 JNS 图 / 域名 / B32。
//
// 2026-12-18 追加两层：
//   1. 顶栏改成显示 NFT 图（v1 `index.html:177` 口径）：`_whois → tokenURI` 的 image
//   2. 教链要求「有 Core ID 的地址优先显示 CoreID NFT 图」→ 多了 JVCore 的
//      `balanceOf → tokenOfOwnerByIndex → tokenURI`，且优先级排在 JNS 之前
// 所以桩必须按 (address, functionName) 分发，不能只看 functionName。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'

const walletMock = vi.hoisted(() => ({
  isConnected: true,
  address: '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373',
  balance: null as bigint | null,
  isConnecting: false,
  connectionError: '',
  connect: vi.fn(),
  disconnect: vi.fn(),
  restoreConnection: vi.fn(),
  formatAddress: () => '0xBE7b...8373',
  formatBalance: () => '0',
}))

const readContract = vi.hoisted(() => vi.fn())

vi.mock('../src/stores/wallet', () => ({
  config: { subscribe: () => () => {} },
  useWalletStore: () => walletMock,
}))
vi.mock('../src/config/client', () => ({
  publicClient: { readContract: (...a: unknown[]) => readContract(...a) },
  wsPublicClient: {},
}))

import App from '../src/App.vue'

const JVCORE = '0x8d214415b9c5F5E4Cf4CbCfb4a5DEd47fb516392'
const JNS = '0xf8AbF36Bb2dc525b1E566d6B42F6Fd1BB2035b89'

const mountApp = async () => {
  const r = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })
  await r.push('/')
  return mount(App, {
    global: {
      plugins: [r],
      stubs: {
        NConfigProvider: { template: '<div><slot /></div>' },
        NLoadingBarProvider: { template: '<div><slot /></div>' },
        NDialogProvider: { template: '<div><slot /></div>' },
        NNotificationProvider: { template: '<div><slot /></div>' },
        NMessageProvider: { template: '<div><slot /></div>' },
      },
    },
  })
}

/** 真实链形态的 tokenURI（本链实测：`data:application/json;base64,` + data:image/svg） */
const CORE_SVG = 'data:image/svg+xml;base64,PHN2Zy8+Q09SRQ=='
const JNS_SVG = 'data:image/svg+xml;base64,PHN2Zy8+Sk5T'
const tokenUri = (fields: Record<string, unknown>) =>
  `data:application/json;base64,${Buffer.from(JSON.stringify(fields), 'utf8').toString('base64')}`
const coreUri = (image: string = CORE_SVG) =>
  tokenUri({ name: 'JVCore #25', description: 'JVCore NFT for Jouleverse core contributors', image, liveness: true })
const jnsUri = (image: string = JNS_SVG, description = 'abc.j') =>
  tokenUri({ name: 'JNS #315', description, image })

interface ChainStub {
  /** Core ID：0n = 没有 Core ID */
  coreTokenId?: bigint
  /** Core ID 的 tokenURI 返回值；null = 读它报错 */
  coreUri?: string | null
  /** JNS：`_whois` 返回值；0n = 没绑域名 */
  jnsTokenId?: bigint
  /** JNS 的 tokenURI 返回值；null = 读它报错 */
  jnsUri?: string | null
}

/** 按 (address, functionName) 分发：两个合约有同名函数（tokenURI），只看名字会撞 */
const stubChain = (o: ChainStub = {}) => {
  const { coreTokenId = 0n, coreUri: cu = coreUri(), jnsTokenId = 315n, jnsUri: ju = jnsUri() } = o
  readContract.mockImplementation((call: { address?: string; functionName?: string }) => {
    const fn = call.functionName
    if (call.address === JVCORE) {
      if (fn === 'balanceOf') return Promise.resolve(coreTokenId === 0n ? 0n : 1n)
      if (fn === 'tokenOfOwnerByIndex') return Promise.resolve(coreTokenId)
      if (fn === 'tokenURI') return cu === null ? Promise.reject(new Error('core tokenURI reverted')) : Promise.resolve(cu)
    }
    if (call.address === JNS) {
      if (fn === '_whois') return Promise.resolve(jnsTokenId)
      if (fn === 'tokenURI') return ju === null ? Promise.reject(new Error('jns tokenURI reverted')) : Promise.resolve(ju)
    }
    return Promise.reject(new Error(`unexpected call: ${call.address} ${fn}`))
  })
}

const callsOf = (address: string, fn: string) =>
  readContract.mock.calls.filter((c) => c[0]?.address === address && c[0]?.functionName === fn)

beforeEach(() => {
  setActivePinia(createPinia())
  walletMock.isConnected = true
  walletMock.address = '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373'
  readContract.mockReset()
})

describe('顶栏地址 — 接线', () => {
  it('绑定了 JNS 域名（无 Core ID）→ 顶栏渲染 JNS NFT 图，alt 是域名，title 带完整 hex', async () => {
    stubChain()
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    const img = link.get('img.wallet-jns-avatar')
    expect(img.attributes('src')).toBe(JNS_SVG)
    expect(img.attributes('alt')).toBe('abc.j')
    expect(link.attributes('title')).toContain(walletMock.address)
    // 有图时不再渲染文字域名（两者并排会把顶栏再次撑宽）
    expect(link.text()).toBe('')
  })

  it('⭐ 有 Core ID 也有域名 → 显示 Core ID 图（不是 JNS 图），alt 是 Core ID 标签', async () => {
    stubChain({ coreTokenId: 25n, jnsTokenId: 315n })
    const w = await mountApp()
    await flushPromises()

    const img = w.get('.wallet-address-link img.wallet-jns-avatar')
    expect(img.attributes('src')).toBe(CORE_SVG)
    expect(img.attributes('alt')).toBe('Core ID #25')
  })

  it('⭐ 只有 Core ID、没绑域名 → 还是 Core ID 图', async () => {
    stubChain({ coreTokenId: 25n, jnsTokenId: 0n })
    const w = await mountApp()
    await flushPromises()

    const img = w.get('.wallet-address-link img.wallet-jns-avatar')
    expect(img.attributes('src')).toBe(CORE_SVG)
  })

  it('⭐ Core ID 的 tokenURI 读不到 → 落到 JNS 图（不因 Core ID 失败而空白）', async () => {
    stubChain({ coreTokenId: 25n, coreUri: null, jnsTokenId: 315n })
    const w = await mountApp()
    await flushPromises()

    const img = w.get('.wallet-address-link img.wallet-jns-avatar')
    expect(img.attributes('src')).toBe(JNS_SVG)
    expect(img.attributes('alt')).toBe('abc.j')
  })

  it('有域名但 tokenURI 里没有内联图（外链会被拦）→ 退回域名文本', async () => {
    stubChain({ jnsUri: tokenUri({ name: 'JNS #315', description: 'abc.j', image: 'https://evil.example/x.png' }) })
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    expect(link.text()).toBe('abc.j')
  })

  it('JNS tokenURI 读不到（抛错）→ 退回 B32（不报错、不空白）', async () => {
    stubChain({ jnsUri: null })
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    // 域名与图都在 tokenURI 的 metadata 里：它读不到就两样都没有（v1 同样后果）
    expect(link.text()).toMatch(/^j3/)
  })

  it('图加载失败（@error）→ 退回文字，不留一块空白（Core ID 档退回 Core ID 标签）', async () => {
    stubChain({ coreTokenId: 25n, jnsTokenId: 315n })
    const w = await mountApp()
    await flushPromises()

    await w.get('.wallet-address-link img.wallet-jns-avatar').trigger('error')
    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    expect(link.text()).toBe('Core ID #25')
  })

  it('这个地址没绑域名（_whois = 0）→ 显示 B32，不是 hex', async () => {
    stubChain({ jnsTokenId: 0n })
    const w = await mountApp()
    await flushPromises()

    const text = w.get('.wallet-address-link').text()
    expect(text).toMatch(/^j3/)
    expect(text.startsWith('0x')).toBe(false)
    // 既然没域名就不该再打 JNS tokenURI
    expect(callsOf(JNS, 'tokenURI')).toHaveLength(0)
  })

  it('链路：没 Core ID 时打 _whois + tokenURI 各一次；有 Core ID 时多打 JVCore 三次', async () => {
    stubChain()
    const w1 = await mountApp()
    await flushPromises()
    await flushPromises()
    expect(callsOf(JNS, '_whois')).toHaveLength(1)
    expect(callsOf(JNS, 'tokenURI')).toHaveLength(1)
    expect(callsOf(JVCORE, 'balanceOf')).toHaveLength(1)
    // 没 Core ID → 不该往下打 tokenOfOwnerByIndex / tokenURI
    expect(callsOf(JVCORE, 'tokenOfOwnerByIndex')).toHaveLength(0)
    expect(callsOf(JVCORE, 'tokenURI')).toHaveLength(0)
    w1.unmount()
  })

  it('有 Core ID 时 JVCore 三次调用只各一次（不因重新渲染反复打 RPC）', async () => {
    stubChain({ coreTokenId: 25n })
    const w = await mountApp()
    await flushPromises()
    await flushPromises()

    expect(callsOf(JVCORE, 'balanceOf')).toHaveLength(1)
    expect(callsOf(JVCORE, 'tokenOfOwnerByIndex')).toHaveLength(1)
    expect(callsOf(JVCORE, 'tokenURI')).toHaveLength(1)
    w.unmount()
  })
})

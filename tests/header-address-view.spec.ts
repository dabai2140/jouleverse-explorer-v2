// 顶栏地址的**接线**测试（2026-12-17）。
//
// header-address.spec.ts 只能证明「优先级函数对」，证明不了「App.vue 真的用了它、
// 且真的去查了链」。这里挂载 App，桩掉钱包 store 与 publicClient，
// 断言连上钱包后顶栏真的显示 JNS 图 / 域名 / B32。
//
// 2026-12-18 追加：顶栏从「只显示域名文本」改成 v1 的做法 —— 显示 JNS NFT 的图
// （`tokenURI` 的 `image`，本链是内联 SVG，图里本身就写着域名）。链路也随之
// 从 `addr2name`(1 次) 换成 `_whois → tokenURI`(2 次)，所以这里的桩按 functionName 分发。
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

/** 真实链形态的 tokenURI（本链实测：`data:application/json;base64,` + image 是内联 SVG） */
const SVG = 'data:image/svg+xml;base64,PHN2Zy8+'
const tokenUri = (fields: Record<string, unknown>) =>
  `data:application/json;base64,${Buffer.from(JSON.stringify(fields), 'utf8').toString('base64')}`

/** 按 functionName 分发桩：`_whois` 给 tokenId，`tokenURI` 给 metadata */
const stubChain = (opts: { tokenId?: bigint; uri?: string | null } = {}) => {
  const { tokenId = 315n, uri = tokenUri({ name: 'JNS #315', description: 'abc.j', image: SVG }) } = opts
  readContract.mockImplementation((call: { functionName?: string }) => {
    if (call.functionName === '_whois') return Promise.resolve(tokenId)
    if (call.functionName === 'tokenURI') {
      return uri === null ? Promise.reject(new Error('tokenURI reverted')) : Promise.resolve(uri)
    }
    return Promise.reject(new Error(`unexpected call: ${call.functionName}`))
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  walletMock.isConnected = true
  walletMock.address = '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373'
  readContract.mockReset()
})

describe('顶栏地址 — 接线', () => {
  it('绑定了 JNS 域名 → 顶栏渲染 NFT 图，alt 是域名，title 带完整 hex', async () => {
    stubChain()
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    const img = link.get('img.wallet-jns-avatar')
    expect(img.attributes('src')).toBe(SVG)
    expect(img.attributes('alt')).toBe('abc.j')
    expect(link.attributes('title')).toContain(walletMock.address)
    // 有图时不再渲染文字域名（两者并排会把顶栏再次撑宽）
    expect(link.text()).toBe('')
  })

  it('有域名但 tokenURI 里没有内联图（外链会被拦）→ 退回域名文本', async () => {
    stubChain({ uri: tokenUri({ name: 'JNS #315', description: 'abc.j', image: 'https://evil.example/x.png' }) })
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    expect(link.text()).toBe('abc.j')
  })

  it('tokenURI 读不到（抛错）→ 整份 profile 拿不到，退回 B32（不报错、不空白）', async () => {
    stubChain({ uri: null })
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    // 域名与图都在 tokenURI 的 metadata 里：它读不到就两样都没有（v1 同样后果）
    expect(link.text()).toMatch(/^j3/)
  })

  it('图加载失败（@error）→ 退回域名文本，不留一块空白', async () => {
    stubChain()
    const w = await mountApp()
    await flushPromises()

    const img = w.get('.wallet-address-link img.wallet-jns-avatar')
    await img.trigger('error')
    const link = w.get('.wallet-address-link')
    expect(link.find('img').exists()).toBe(false)
    expect(link.text()).toBe('abc.j')
  })

  it('这个地址没绑域名（_whois = 0）→ 显示 B32，不是 hex', async () => {
    stubChain({ tokenId: 0n })
    const w = await mountApp()
    await flushPromises()

    const text = w.get('.wallet-address-link').text()
    expect(text).toMatch(/^j3/)
    expect(text.startsWith('0x')).toBe(false)
    // 链上只问了 _whois，既然没域名就不该再打 tokenURI
    expect(readContract).toHaveBeenCalledTimes(1)
    expect(readContract.mock.calls[0][0]).toMatchObject({ functionName: '_whois' })
  })

  it('链路是 _whois → tokenURI 各一次（不因重新渲染反复打 RPC）', async () => {
    stubChain()
    const w = await mountApp()
    await flushPromises()
    await flushPromises()

    expect(readContract).toHaveBeenCalledTimes(2)
    expect(readContract.mock.calls[0][0]).toMatchObject({ functionName: '_whois' })
    expect(readContract.mock.calls[1][0]).toMatchObject({ functionName: 'tokenURI' })
    w.unmount()
  })
})

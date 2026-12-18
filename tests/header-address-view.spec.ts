// 顶栏地址的**接线**测试（2026-12-17）。
//
// header-address.spec.ts 只能证明「优先级函数对」，证明不了「App.vue 真的用了它、
// 且真的去查了 addr2name」。这里挂载 App，桩掉钱包 store 与 publicClient，
// 断言连上钱包后顶栏真的显示域名 / B32。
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

beforeEach(() => {
  setActivePinia(createPinia())
  walletMock.isConnected = true
  walletMock.address = '0xBE7ba958c5b5b72669395f9C667BAE5e7d698373'
  readContract.mockReset()
})

describe('顶栏地址 — 接线', () => {
  it('绑定了 JNS 域名 → 顶栏显示域名，title 里带完整 hex', async () => {
    readContract.mockResolvedValue('abc')
    const w = await mountApp()
    await flushPromises()

    const link = w.get('.wallet-address-link')
    expect(link.text()).toBe('abc.j')
    expect(link.attributes('title')).toContain(walletMock.address)
  })

  it('没绑域名（addr2name 抛错 / 回空）→ 显示 B32，不是 hex', async () => {
    readContract.mockRejectedValue(new Error('address without bound JNS'))
    const w = await mountApp()
    await flushPromises()

    const text = w.get('.wallet-address-link').text()
    expect(text).toMatch(/^j3/)
    expect(text.startsWith('0x')).toBe(false)
    // 进的是地址详情页，不是别的地方
    expect(w.get('.wallet-address-link').attributes('href') ?? '').toContain(`/address/${walletMock.address}`)
  })

  it('查域名只打 addr2name 一次（不因重新渲染反复打 RPC）', async () => {
    readContract.mockResolvedValue('abc')
    const w = await mountApp()
    await flushPromises()
    await flushPromises()

    expect(readContract).toHaveBeenCalledTimes(1)
    expect(readContract.mock.calls[0][0]).toMatchObject({ functionName: 'addr2name' })
    w.unmount()
  })
})

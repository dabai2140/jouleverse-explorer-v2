import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

/**
 * 地址页「合约源码与验证」区（v1 `addressInfo.html:336-470` 对等）。
 *
 * 这个组件补的是一个**位置**缺口：ContractSourceVerify / ContractDeployment 早在
 * `/contracts` 注册目录里有，但地址页完全没有入口（v1 是内嵌在地址页的）。
 * 所以这里测的重点也是「在不在、什么时候不在」：
 *   - 清单外地址：整块不渲染（v1 同 ng-if，不给假开关）
 *   - 清单内地址：默认收起；点开才 fetch 源码（几万行不该页面加载就下）
 *   - 地址切换（组件复用）时源码必须清掉，不能串到下一个合约
 */

const manifestState = vi.hoisted(() => ({ entry: undefined as unknown }))

vi.mock('../src/contracts/deployment-manifest', () => ({
  findManifestByAddress: () => manifestState.entry,
}))

// ContractSourceVerify 内部依赖 worker/viem/solc，这里只关心「它被渲染了」
vi.mock('../src/components/ContractSourceVerify.vue', () => ({
  default: { name: 'ContractSourceVerify', props: ['address'], template: '<div class="stub-verify" />' },
}))

const fetchSpy = vi.fn(async () => ({ ok: true, status: 200, text: async () => 'contract SJ { }' }))
vi.stubGlobal('fetch', fetchSpy)

import ContractSourceSection from '../src/components/ContractSourceSection.vue'

const ADDR = '0x7fba9BB966189Db8C4fE33B7bf67Bfa24203c6AD'
const ENTRY = { key: 'wj', tag: 'Wrapped Joule', address: ADDR, sourceFile: 'WJ.sol', contractName: 'WJ', solcVersion: '0.8.17' }

beforeEach(() => {
  manifestState.entry = ENTRY
  fetchSpy.mockClear()
})

describe('ContractSourceSection — 清单外地址什么都不显示', () => {
  it('不在部署清单 → 整块不渲染（v1 同 ng-if）', () => {
    manifestState.entry = undefined
    const w = mount(ContractSourceSection, { props: { address: ADDR } })
    expect(w.find('.src-section').exists()).toBe(false)
  })
})

describe('ContractSourceSection — 默认收起，点开才拉源码', () => {
  it('首屏不 fetch（几万行源码不该页面加载就下载）', () => {
    mount(ContractSourceSection, { props: { address: ADDR } })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('点「显示合约源代码」→ 拉 ./contracts/<sourceFile> 并渲染', async () => {
    const w = mount(ContractSourceSection, { props: { address: ADDR } })
    await w.find('h3 button').trigger('click')
    await flushPromises()
    expect(fetchSpy).toHaveBeenCalledWith('./contracts/WJ.sol')
    expect(w.find('.src-pre').text()).toContain('contract SJ')
  })

  it('验证按钮一直在（不用先展开源码）', () => {
    const w = mount(ContractSourceSection, { props: { address: ADDR } })
    expect(w.find('.stub-verify').exists()).toBe(true)
  })
})

describe('ContractSourceSection — 换地址要清掉上一个合约的源码', () => {
  it('展开后换地址 → 源码清空且回到收起态', async () => {
    const w = mount(ContractSourceSection, { props: { address: ADDR } })
    await w.find('h3 button').trigger('click')
    await flushPromises()
    expect(w.find('.src-pre').exists()).toBe(true)

    await w.setProps({ address: '0xf8AbF36Bb2dc525b1E566d6B42F6Fd1BB2035b89' })
    await flushPromises()
    expect(w.find('.src-pre').exists()).toBe(false)
  })
})

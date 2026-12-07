import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'

/**
 * CryptoJunksWall 视图层用例（component-gate 拦下的第 3 个）。
 *
 * 这个组件的价值不在「把像素图排出来」，而在它对外部状态的三条判定：
 *   1. 详情链接只在路由**真的存在**时才生成 —— 否则就是死链
 *      （2026-11-21 的 /block/<哈希> 就是「加了链接才暴露是坏的」）
 *   2. 参照表加载失败必须明说，不能静默降级成「全部普通」
 *   3. 枚举失败给重试，且不能退化成「你有 0 枚」
 */

const enumState = vi.hoisted(() => ({
  items: [] as { tokenId: number; uri?: string }[],
  loading: false,
  error: '' as string,
  hasMore: false,
  loadMore: vi.fn(),
}))

vi.mock('../src/composables/useNftEnumeration', () => ({
  useNftEnumeration: () => enumState,
}))

const refState = vi.hoisted(() => ({ loaded: true, fail: false, throw: false }))

vi.mock('../src/utils/junk-reference', () => ({
  loadJunkReference: async () => {
    // 真实契约：失败**返回 null**，不抛（见 utils/junk-reference.ts 的 catch）
    if (refState.fail) return null
    if (refState.throw) throw new Error('golden_idx.json 404')
    return { golden: Array.from({ length: 10000 }, () => 0), alien: [], ape: [], zombie: [] }
  },
}))

vi.mock('../src/i18n', () => ({
  t: (k: string, opts?: Record<string, unknown>) => (opts?.err ? `${k}:${opts.err}` : k),
}))

import CryptoJunksWall from '../src/components/CryptoJunksWall.vue'

const mountWall = async (hasRoute: boolean) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      ...(hasRoute
        ? [{ path: '/cryptojunks/page/:pageId/id/:junkId', name: 'cryptojunks', component: { template: '<div />' } }]
        : []),
    ],
  })
  await router.push('/')
  const w = mount(CryptoJunksWall, {
    props: { address: '0x1111111111111111111111111111111111111111', total: 2 },
    global: { plugins: [router] },
  })
  await flushPromises()
  return w
}

beforeEach(() => {
  refState.fail = false
  refState.throw = false
  enumState.items = [{ tokenId: 7 }, { tokenId: 5000 }]
  enumState.loading = false
  enumState.error = ''
  enumState.hasMore = false
  enumState.loadMore.mockReset()
})

afterEach(() => { refState.fail = false; refState.throw = false })

describe('CryptoJunksWall — 详情链接只在路由存在时生成', () => {
  it('P5-4 路由未注册时渲染成 div，不产生死链', async () => {
    const w = await mountWall(false)
    // router-link 会渲染成 <a href>；没有路由时必须是普通 div
    expect(w.findAll('a.junk-cell')).toHaveLength(0)
    expect(w.findAll('.junk-cell').length).toBeGreaterThan(0)
  })

  it('路由注册后同一个组件自动变成可点链接（无需改组件）', async () => {
    const w = await mountWall(true)
    const links = w.findAll('a.junk-cell')
    expect(links.length).toBe(2)
    expect(links[0].attributes('href')).toContain('/cryptojunks/page/0/id/7')
  })
})

describe('CryptoJunksWall — 参照表失败要明说', () => {
  it('加载成功不提示', async () => {
    const w = await mountWall(true)
    expect(w.find('.junk-ref-warn').exists()).toBe(false)
  })

  it('即便加载器违约抛错，也不把异常抛进 mounted（否则整个 run 变红）', async () => {
    refState.throw = true
    const w = await mountWall(true)
    expect(w.find('.junk-ref-warn').exists()).toBe(true)
    expect(w.findAll('.junk-cell').length).toBeGreaterThan(0)
  })

  it('加载失败给出显式警告，而不是装作「都不是金标」', async () => {
    refState.fail = true
    const w = await mountWall(true)
    expect(w.find('.junk-ref-warn').exists()).toBe(true)
    // 图仍要渲染——junks 本身能显示，不该因为参照表挂了整块空白
    expect(w.findAll('.junk-cell').length).toBeGreaterThan(0)
  })
})

describe('CryptoJunksWall — 枚举失败与空态不能混为一谈', () => {
  it('枚举出错时展示错误 + 重试，且重试真的调用 loadMore', async () => {
    enumState.items = []
    enumState.error = 'RPC timeout'
    const w = await mountWall(true)

    const err = w.find('.junk-wall-error')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain('RPC timeout')

    await err.find('button').trigger('click')
    expect(enumState.loadMore).toHaveBeenCalledTimes(1)
  })
})

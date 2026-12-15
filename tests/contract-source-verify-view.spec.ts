import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

/**
 * ContractSourceVerify 视图层用例（component-gate 拦下的第 4 个，也是最大的一个）。
 *
 * 这个面板的判据全在「什么情况下**不要**给出结论」：
 *   - 不在清单里 → 明说原因，不要退化成一个更宽松的验证（会让人觉得验过了）
 *   - 编译器版本没有 → 明说，不要用别的版本凑一个结论
 *   - 链上无代码 → 明说，不要报「不一致」
 *   - 结论必须四种状态分开，不能合并成「通过 / 不通过」
 *
 * 纯比对算法已由 bytecode-verification.spec.ts / contract-reproducibility.spec.ts 覆盖，
 * 这里只测「接线与呈现」——即纯函数算对了之后有没有被正确用上。
 */

const ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'

const manifestState = vi.hoisted(() => ({ entry: undefined as unknown }))
const chainState = vi.hoisted(() => ({ code: '0x6080' as string }))
const compileState = vi.hoisted(() => ({
  result: { ok: true } as Record<string, unknown>,
}))

vi.mock('../src/contracts/deployment-manifest', () => ({
  solcBinVersions: ['0.8.0', '0.8.17'],
  isSolcVersionSupported: (v: string) => v === '0.8.0' || v === '0.8.17',
  findManifestByAddress: () => manifestState.entry,
}))

vi.mock('../src/utils/solc-worker-client', () => ({
  SolcWorkerClient: class {
    async compile() { return compileState.result }
    destroy() {}
  },
}))

// viem 只用于 getCode；不要真的连网
vi.mock('viem', async () => {
  const actual = await vi.importActual<typeof import('viem')>('viem')
  return {
    ...actual,
    createPublicClient: () => ({ getCode: async () => chainState.code }),
    http: () => ({}),
  }
})
vi.mock('../src/config/chain', () => ({ jouleverseChain: { id: 3666 } }))

// 纯比对算法的返回值由用例直接指定：这里要测的是「算法结论→界面文案」这一段
const compareState = vi.hoisted(() => ({
  basic: { matchType: 'exact' as string, similarity: 100 },
  repro: { reproducible: true, immutableSlotCount: 0, residualDiffBytes: [] as number[] },
}))
vi.mock('../src/utils/bytecode-verification', () => ({
  compareBytecode: () => compareState.basic,
}))
vi.mock('../src/utils/contract-reproducibility', () => ({
  compareReproducibility: () => compareState.repro,
  flattenImmutableSlots: () => [],
  readImmutableValues: () => [],
}))

import ContractSourceVerify from '../src/components/ContractSourceVerify.vue'

// 源码是 `fetch('./contracts/<file>')` 取的。jsdom 里相对 URL 会解析失败
// （parseURL 报 "Failed to parse URL from ./contracts/…"），必须给 fetch 一个桩。
// ⚠️ 这个桩必须在 import 组件之前装好？不需要——测试函数体内引用全局即可。
// 组件自己 `new Worker(...)`；jsdom 没有 Worker。编译结果由 SolcWorkerClient 桩决定，
// 所以这里只需要一个能被 new 出来的空壳。
vi.stubGlobal('Worker', class { postMessage() {} terminate() {} addEventListener() {} removeEventListener() {} })

vi.stubGlobal('fetch', async (url: string) => ({
  ok: true,
  status: 200,
  text: async () => `// stub source for ${String(url)}`,
}))

const ENTRY = {
  key: 'wj',
  address: ADDRESS,
  sourceFile: 'WJ.sol',
  contractName: 'WJ',
  solcVersion: '0.8.17',
}

const mountPanel = () => mount(ContractSourceVerify, { props: { address: ADDRESS as `0x${string}` } })

// verify() 内部是「动态 import viem → 读代码 → 动态 import chain」的链式 await，
// 单次 flushPromises 只推进一层微任务队列，按钮会一直停在 loading。
//
// ⚠️ 这里**不能**用固定轮数（曾是 `for (i < 12) { flushPromises(); setTimeout 0 }`）。
// 动态 import 走真模块图，快慢取决于机器：本地 12 轮够用，CI 慢机器上就跑不完，
// 于是 `.error` / `.result` 还没渲染 → 出现「Cannot call text on an empty DOMWrapper」。
// 判据改成「等它真的结算」：每个用例断言的不是 error 就是 result，二者出现一个即结算，
// 超时 5s 给慢机器留足余量，比数轮次稳定且不再随机器快慢漂移。
const runVerify = async (w: ReturnType<typeof mountPanel>) => {
  await w.find('button').trigger('click')
  await vi.waitFor(
    () => expect(w.find('.error').exists() || w.find('.result').exists()).toBe(true),
    { timeout: 5000, interval: 10 },
  )
  await flushPromises()
}

beforeEach(() => {
  manifestState.entry = ENTRY
  chainState.code = '0x6080'
  compileState.result = {
    ok: true,
    bytecode: '0x6080',
    compilerVersion: '0.8.17+commit.8df45f5f',
    immutableReferences: {},
  }
  compareState.basic = { matchType: 'exact', similarity: 100 }
  compareState.repro = { reproducible: true, immutableSlotCount: 0, residualDiffBytes: [] }
})

describe('ContractSourceVerify — 不该给结论时必须拒绝', () => {
  it('不在部署清单 → 明确说明缺什么，且不发链上请求', async () => {
    manifestState.entry = undefined
    const w = mountPanel()
    expect(w.find('.hint').text()).toContain('未登记')

    await runVerify(w)
    const err = w.find('.error').text()
    expect(err).toContain('不在部署清单')
    // 关键：说明为什么不能自动推得，而不是只说「不支持」
    expect(err).toContain('编译器版本')
    expect(w.find('.result').exists()).toBe(false)
  })

  it('清单里的编译器版本不可用 → 列出可用版本，不偷偷换版本编译', async () => {
    manifestState.entry = { ...ENTRY, solcVersion: '0.4.24' }
    const w = mountPanel()
    await runVerify(w)

    const err = w.find('.error').text()
    expect(err).toContain('0.4.24')
    expect(err).toContain('0.8.17')
    expect(w.find('.result').exists()).toBe(false)
  })

  it('链上无合约代码 → 说「没有代码」，不能报成「不一致」', async () => {
    chainState.code = '0x'
    const w = mountPanel()
    await runVerify(w)

    expect(w.find('.error').text()).toContain('没有合约代码')
    expect(w.find('.result').exists()).toBe(false)
  })

  it('编译失败 → 带上失败原因，不给结论标签', async () => {
    compileState.result = { ok: false, reason: 'ParserError', message: 'Expected ;' }
    const w = mountPanel()
    await runVerify(w)

    const err = w.find('.error').text()
    expect(err).toContain('ParserError')
    expect(err).toContain('Expected ;')
    expect(w.find('.result').exists()).toBe(false)
  })
})

describe('ContractSourceVerify — 四种结论必须分开表述', () => {
  it('完全一致 → 完全相同', async () => {
    const w = mountPanel()
    await runVerify(w)
    expect(w.find('.result').text()).toContain('完全相同')
  })

  it('仅元数据不同 → 不能写成「完全相同」，也不能写成「不一致」', async () => {
    compareState.basic = { matchType: 'metadata', similarity: 99 }
    const w = mountPanel()
    await runVerify(w)

    const text = w.find('.result').text()
    expect(text).toContain('本体一致')
    expect(text).toContain('元数据')
    expect(text).not.toContain('完全相同')
  })

  it('仅 immutable 不同 → 单独一档，并说明这些值由构造函数写入', async () => {
    compareState.basic = { matchType: 'mismatch', similarity: 92 }
    compareState.repro = { reproducible: true, immutableSlotCount: 3, residualDiffBytes: [] }
    const w = mountPanel()
    await runVerify(w)

    const text = w.find('.result').text()
    expect(text).toContain('immutable')
    expect(text).toContain('3')
    expect(text).toContain('构造函数')
  })

  it('真的不一致 → 给出相似度，并列出可能的三种原因', async () => {
    compareState.basic = { matchType: 'mismatch', similarity: 41 }
    compareState.repro = { reproducible: false, immutableSlotCount: 0, residualDiffBytes: [3, 9] }
    const w = mountPanel()
    await runVerify(w)

    const text = w.find('.result').text()
    expect(text).toContain('不一致')
    expect(text).toContain('41')
    expect(text).toContain('编译参数')
  })
})

describe('ContractSourceVerify — 结论里要给出可核对的事实', () => {
  it('展示编译器版本与两侧字节数（用户据此自己判断，不只信标签）', async () => {
    const w = mountPanel()
    await runVerify(w)

    const text = w.find('.result').text()
    expect(text).toContain('0.8.17')
    expect(text).toContain('字节')
  })
})

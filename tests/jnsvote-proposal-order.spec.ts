// JNSVote 提案列表顺序：**最新在前**（2026-12-16 修）
//
// v1 是「边读边插」的倒序（jnsVoteInfoController.js:234-238）：
//   while (j < len && info.id < all[j].id) j++
//   allProposals.splice(j, 0, info)
// 结果 allProposals[0] 是 id 最大的（最新）提案。
// v2 用 multicall 一次性拿到 1..N 后直接按 id 升序 push → 页面顶部变成 #1（最早那条）。
import { describe, it, expect, vi, beforeEach } from 'vitest'

const multicall = vi.fn()
/** 提案数（可变）：用 let 方便后续加用例 */
let total = 3

/**
 * ⚠️ 本 composable 的两处 multicall 返回形状不同（真实约定）：
 *   _totalProposals（allowFailure:false）→ 直接是结果值数组
 *   _proposals（allowFailure:true）      → [{ status, result }]
 */
beforeEach(() => {
  total = 3
  multicall.mockImplementation(async (opts: { contracts?: { functionName?: string; args?: unknown[] }[]; allowFailure?: boolean }) => {
    const cs = opts.contracts ?? []
    if (cs[0]?.functionName === '_totalProposals') return [BigInt(total)]
    return cs.map((c) => {
      const id = Number(c.args?.[0] ?? 0)
      return {
        status: 'success',
        result: [`提案 ${id}`, `ipfs://cid${id}`, 100n, 200n, 1n, 0n, 1n, 1n, 10n, false],
      }
    })
  })
})

vi.mock('@/config/client', () => ({
  publicClient: { get multicall() { return multicall }, getBlockNumber: async () => 1000n, readContract: vi.fn() },
}))

import { useJNSVote } from '@/composables/useJNSVote'

describe('JNSVote 提案排序', () => {
  it('列表最新在前：#N … #1（与 v1 一致）', async () => {
    const s = useJNSVote()
    await s.loadProposals()
    expect(s.proposals.value.map(p => p.id)).toEqual([3, 2, 1])
  })

  it('第 0 项是 id 最大的提案（首页展示的就是最新那条）', async () => {
    const s = useJNSVote()
    await s.loadProposals()
    expect(s.proposals.value[0].id).toBe(Math.max(...s.proposals.value.map(p => p.id)))
  })
})

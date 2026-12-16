// 签到统计：默认月份必须是**最新**的月份（2026-12-16 修）
//
// 背景 bug：monthKeysArr 是降序数组（insertMonthKey 把更新的月份插到前面），
// 但 loadMore() 里取默认月份写成了 monthKeysArr[length - 1] → 拿到已加载范围内
// **最老**的那个月。更糟的是 shouldContinue() 一看「当前月已完整」就停掉自动加载，
// 于是页面停在几个月前、并显示「数据完整」——用户不会觉得这是 bug，只会以为没新数据。
// v1 取的是 monthKeys[0]（coreCheckInInfoController.js:588）。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const readContract = vi.fn()
const multicall = vi.fn()
vi.mock('@/config/client', () => ({
  publicClient: {
    get readContract() { return readContract },
    get multicall() { return multicall },
  },
}))

import { useCheckinStats } from '@/composables/useCheckinStats'

const SUPPLY = 6
// 6 枚徽章分属 3 个月（新→旧），模拟「最新月有几条、往前依次更旧」
const MONTH_OF = ['2026-12', '2026-12', '2026-11', '2026-11', '2026-10', '2026-10']

// 假链：tokenId=i → coreId=i、block=1000+i、timestamp=该月 15 日。
// 注意两种 multicall 返回形状不同（是本 composable 的真实约定）：
//   tokenByIndex（allowFailure:false）→ 直接用返回值数组
//   getPOPInfo（allowFailure:true）  → [{ status, result }]
beforeEach(() => {
  readContract.mockImplementation(async () => BigInt(SUPPLY))
  multicall.mockImplementation(async ({ contracts }: {
    contracts: { functionName: string; args: unknown[] }[]
  }) => {
    if (contracts[0].functionName === 'tokenByIndex') {
      return contracts.map((c) => BigInt(c.args[0] as number))
    }
    return contracts.map((c) => {
      const id = Number(c.args[0])
      const ts = Date.parse(`${MONTH_OF[id]}-15T00:00:00Z`) / 1000
      return { status: 'success', result: [BigInt(id), 1000n + BigInt(id), BigInt(ts)] }
    })
  })
})

afterEach(() => vi.clearAllMocks())

describe('签到统计 默认月份', () => {
  it('默认展示最新的 2026-12（不是已加载范围内最老的 2026-10）', async () => {
    const s = useCheckinStats()
    await s.init()
    expect(s.loadedCount.value).toBe(SUPPLY)
    expect(s.currentMonthKey.value).toBe('2026-12')
  })

  it('monthKeys 是降序，默认月 = 第 0 项（断言排序方向，防止再改成升序却没改下标）', async () => {
    const s = useCheckinStats()
    await s.init()
    expect(s.monthKeys.value).toEqual(['2026-12', '2026-11', '2026-10'])
    expect(s.currentMonthKey.value).toBe(s.monthKeys.value[0])
  })

  it('默认月判「数据完整」后自动加载停止，展示的仍是最新月份', async () => {
    const s = useCheckinStats()
    await s.init()
    await new Promise(r => setTimeout(r, 50))
    expect(s.currentMonthKey.value).toBe('2026-12')
    expect(s.currentMonthIntegrity.value?.message).toContain('数据完整')
  })
})

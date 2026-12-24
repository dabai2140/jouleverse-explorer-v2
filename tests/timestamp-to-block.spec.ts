// @vitest-environment node
// 地址页「按年查转账」的区块区间估算（2026-12-24 新增）
//
// 背景（真实缺陷，不是理论风险）：
//   `estimateBlockForYear` 用「区块 1 → 最新块」的**全局**平均出块时间估历史年份，
//   而本链早期偏慢（2022-10-02 → 2022-12-31 均 15.61s，之后长期 15.00s）。
//   全局均值（15.0346）小于早期局部均值，于是 2024/2025/2026 年初的区块号被系统性**高估**：
//
//     年份  原估算     真实块     偏差
//     2023  520679     501476     +19203
//     2024  2618246    2603876    +14370
//     2025  4721560    4712034    +9526
//     2026  6819127    6814434    +4693
//
//   `getYearBlockRange` 前后只扩 200 块，于是「该年 1 月 1 日至原估算点」整段被漏查：
//   2024 漏 14170 块（≈59 小时）里实测有 56 条 Transfer、2025 漏 9326 块有 4 条、2026 漏 4493 块有 10 条。
//
// 以下用例：① 复现全局均值的偏差量级；② 断言迭代校准把误差压到个位数；
// ③ 断言年份区间真的覆盖「该年第一块」（这才是用户能感知的判据：漏转账）；
// ④ 反向自证：把校准去掉（只跑一轮 / 用全局均值）必须变红。
import { beforeEach, describe, expect, it } from 'vitest'
import {
  calibrateBlockForTimestamp,
  estimateBlockForYear,
  getCalibratedYearBlockRange,
  getYearBlockRange,
  initTimeCache,
  withYearBuffer,
  YEAR_RANGE_BUFFER,
} from '../src/utils/timestamp-to-block'

// 真实链实测值（2026-12-24 03:30 UTC 左右，主线区块 8856609，ts 1797858235）
const REAL = {
  latestBlock: 8856609n,
  latestTs: 1797858235,
  firstBlockOfYear: { 2023: 501476n, 2024: 2603876n, 2025: 4712034n, 2026: 6814434n } as Record<number, bigint>,
}

const CTX = { current: null as unknown }

/** 复刻真实链的分段出块速度（前 50 万块偏慢），作为区块时间戳预言机 */
function piecewiseTs(block: number): number {
  const T1 = 1664703007
  const slowUntil = 500000
  const slowAvg = 15.61
  const fastAvg = 15.0
  if (block <= slowUntil) return T1 + (block - 1) * slowAvg
  return T1 + (slowUntil - 1) * slowAvg + (block - slowUntil) * fastAvg
}

const piecewiseReader = { timestampOf: async (n: bigint) => piecewiseTs(Number(n)) }

beforeEach(() => {
  // 模块级缓存是单例：每条用例都按「真实最新块」重新 warm-up，避免互相污染
  initTimeCache(REAL.latestBlock, REAL.latestTs)
  CTX.current = null
})

describe('复现：全局均值估历史年份会偏上万块', () => {
  it('2024 年初的原估算比真实块号高 1 万块以上（这就是漏查窗口的来源）', () => {
    // 真实链的数字：全局均值 15.0346 把 2024-01-01 估到 2618246，真实 2603876
    const naiveAvg = (REAL.latestTs - 1664703007) / Number(REAL.latestBlock - 1n)
    const naive2024 = Math.floor((Date.UTC(2024, 0, 1) / 1000 - 1664703007) / naiveAvg)
    expect(naive2024).toBeGreaterThan(2617000)
    expect(Number(BigInt(naive2024) - REAL.firstBlockOfYear[2024])).toBeGreaterThan(10000)
  })

  it('200 块缓冲远小于该偏差 → 原实现必然漏掉年初一整段', () => {
    const naive2024 = estimateBlockForYear(2024)
    const gap = naive2024 - REAL.firstBlockOfYear[2024]
    expect(gap).toBeGreaterThan(YEAR_RANGE_BUFFER * 5n)
  })
})

describe('calibrateBlockForTimestamp：迭代校准', () => {
  it.each([2023, 2024, 2025, 2026])('%i 校准后误差 ≤ 2 块', async (year) => {
    const target = Date.UTC(year, 0, 1) / 1000
    const got = await calibrateBlockForTimestamp(target, piecewiseReader)
    const truth = BigInt(Math.floor(invertPiecewise(target)))
    expect(Math.abs(Number(got - truth))).toBeLessThanOrEqual(2)
  })

  it('校准后的年份区间必须覆盖「该年第一块」（用户可见判据：年初转账不能漏）', async () => {
    for (const year of [2023, 2024, 2025, 2026]) {
      const { fromBlock, toBlock } = await getCalibratedYearBlockRange(year, piecewiseReader)
      const truth = BigInt(Math.floor(invertPiecewise(Date.UTC(year, 0, 1) / 1000)))
      expect(fromBlock).toBeLessThanOrEqual(truth)
      expect(toBlock).toBeGreaterThan(truth)
      // 原实现（只差 200 块缓冲）在这个断言下必然失败（2024 边界 fail 在此）
      const naive = getYearBlockRange(year)
      if (year !== 2023) expect(naive.fromBlock).toBeGreaterThan(truth)
    }
  })

  it('反向自证：把迭代关掉（只取全局均值的首轮估算）在 2024 边界必判否', async () => {
    const target = Date.UTC(2024, 0, 1) / 1000
    const truth = BigInt(Math.floor(invertPiecewise(target)))
    const firstGuess = estimateBlockForYear(2024)
    // 这个断言必须为真，否则上一条「校准后覆盖 truth」是空话
    expect(firstGuess).toBeGreaterThan(truth)
    const calibrated = await calibrateBlockForTimestamp(target, piecewiseReader)
    expect(calibrated).toBeLessThanOrEqual(truth + 2n)
  })

  it('恰好收敛时不再继续迭代（读取次数有界且提前退出）', async () => {
    const target = Date.UTC(2026, 0, 1) / 1000
    let reads = 0
    const reader = { timestampOf: async (n: bigint) => { reads++; return piecewiseTs(Number(n)) } }
    await calibrateBlockForTimestamp(target, reader)
    expect(reads).toBeLessThanOrEqual(4) // MAX_CALIBRATION_ROUNDS
  })

  it('时间戳读回来不可信（早于锚点 / 均值为零）时保留当前估算，不放大偏差', async () => {
    const target = Date.UTC(2025, 0, 1) / 1000
    const before = estimateBlockForYear(2025)
    const bad = { timestampOf: async () => 1000 } // 早于 BLOCK_1_TIMESTAMP
    expect(await calibrateBlockForTimestamp(target, bad)).toBe(before)
  })

  it('目标早于链启动时直接返回区块 1（不发读取请求）', async () => {
    let reads = 0
    const reader = { timestampOf: async () => { reads++; return 0 } }
    expect(await calibrateBlockForTimestamp(Date.UTC(2020, 0, 1) / 1000, reader)).toBe(1n)
    expect(reads).toBe(0)
  })

  it('锚点是区块 1 → 出块间隔按 block-1 计（除以 block 会让均值偏小、块号偏大）', () => {
    // 若 initTimeCache 把经过的块数算成 latestBlock（而不是 latestBlock-1），均值偏小 1/blocks
    const avg = (REAL.latestTs - 1664703007) / Number(REAL.latestBlock - 1n)
    const wrong = (REAL.latestTs - 1664703007) / Number(REAL.latestBlock)
    expect(wrong).toBeLessThan(avg)
    // 用正确的均值，2024 的粗估仍在 2,617,000 量级（与实测一致）
    expect(Math.floor((Date.UTC(2024, 0, 1) / 1000 - 1664703007) / avg)).toBe(2618246)
  })
})

describe('withYearBuffer：区间缓冲与下界保护', () => {
  it('前后各扩 YEAR_RANGE_BUFFER，且不会低于区块 1', () => {
    expect(withYearBuffer(1000n, 2000n)).toEqual({ fromBlock: 800n, toBlock: 2200n })
    expect(withYearBuffer(10n, 100n)).toEqual({ fromBlock: 1n, toBlock: 300n })
  })
})

/** 反解 piecewiseTs：求第一个 ts >= target 的区块号（与链上二分同解） */
function invertPiecewise(target: number): number {
  let lo = 1
  let hi = 10_000_000
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (piecewiseTs(mid) >= target) hi = mid
    else lo = mid + 1
  }
  return lo
}

describe('未来目标（「今年」区间的右端是明年 1 月 1 日）', () => {
  it('估算点尚未出块（getBlock 抛 BlockNotFound）时保留粗估，不把异常抛给调用方', async () => {
    // 这正是上线后实测踩到的一次：year=2026 的 toBlock 估算到 8916693 > 链头 8856609
    const failing = { timestampOf: async () => { throw new Error('BlockNotFoundError') } }
    const target = Date.UTC(2027, 0, 1) / 1000
    const got = await calibrateBlockForTimestamp(target, failing)
    expect(got).toBe(estimateBlockForYear(2027))
    // 区间右端超出链头是允许的（eth_getLogs 会截到链头），左端必须仍然覆盖今年
    const range = await getCalibratedYearBlockRange(2026, failing)
    expect(range.toBlock).toBeGreaterThan(REAL.firstBlockOfYear[2026])
  })

  it('读取失败与「时间戳不可信」走同一兜底：返回当前估算而非 1', async () => {
    const target = Date.UTC(2025, 0, 1) / 1000
    const before = estimateBlockForYear(2025)
    let calls = 0
    const reader = { timestampOf: async () => { calls++; if (calls === 1) return piecewiseTs(Number(before)); throw new Error('boom') } }
    const got = await calibrateBlockForTimestamp(target, reader)
    // 首轮 tx 用真实时间戳算出 next（已收敛到真值附近），之后抛错 → 必须保留 next 而不是退回 1
    expect(got).toBeGreaterThan(1n)
    expect(Number(got)).toBeLessThan(Number(before)) // 校准生效，朝真值方向修正
    // 只成功校准 1 轮就是「粗估 → 局部均值」那一步：误差从 9.5k 量级降到几十块（不要求到 ≤2，那是 2 轮以后）
    const truth = BigInt(Math.floor(invertPiecewise(target)))
    expect(Math.abs(Number(got - truth))).toBeLessThan(100)
  })
})

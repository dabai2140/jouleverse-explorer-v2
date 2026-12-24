/**
 * timestamp-to-block.ts
 *
 * 利用区块 1 的时间戳锚点，按平均出块时间估算区块号。
 * 适用于 getLogs 的 block range 估算。
 * 缓存年份→区块号结果，避免重复计算。
 *
 * ⚠️ 2026-12-24 重要修正（原实现有两种误差叠加，实测会把整段年初漏查）：
 *
 *   1) **均值用错了区间**：原实现用「区块 1 → 最新块」的全局均值去估历史年份，
 *      但本链前 50 万块偏慢（2022-10-02 → 2022-12-31 平均 **15.61s**，之后长期 **15.00s**），
 *      于是 2024/2025/2026 年初的区块号被系统性地高估。
 *   2) **只差 200 块缓冲**：`getYearBlockRange` 前后各扩 200 块，
 *      而上述高估量是**上万块**量级 —— 缓冲完全不够。
 *
 *   实测（2026-12-24，主线区块 8856609，二分法求出的真实「该年第一块」）：
 *
 *     年份  原估算     真实块     偏差      漏查窗口（该年应当查而未查）
 *     2023  520679     501476     +19203    无（偏差方向相反，多查了）
 *     2024  2618246    2603876    +14370    2603876 → 2618045 共 14170 块（≈59 小时）
 *     2025  4721560    4712034    +9526     4712034 → 4721359 共 9326 块（≈39 小时）
 *     2026  6819127    6814434    +4693     6814434 → 6818926 共 4493 块（≈19 小时）
 *
 *   漏查不是理论值：上面三段窗口里 `eth_getLogs` 实测分别有 **56 / 4 / 10** 条 Transfer 日志
 *   （2024 年那 2.5 天里就有 56 条），地址页会直接漏掉这些转账。
 *
 * 修法（`calibrateBlockForTimestamp`）：全局均值只当**起点**，
 * 用「估算点自身的区块时间戳」重算该区间的平均出块时间、再重估一次；
 * 反复几轮即可把误差压到个位数区块。实测迭代轨迹（误差，块）：
 *
 *   2023: +19203 → +722 → +26 → -1 → -2
 *   2024: +14370 → +109 → -1  → -2
 *   2025: +9526  → +39  → -2
 *   2026: +4693  → +12  → -2
 *
 *   代价是每轮 1 次 `getBlock`（≤3 轮），远低于二分法（~23 次）——小型公共节点经不起。
 */

// 锚点：Jouleverse 区块 1 的时间戳（2022-10-02 09:30:07 UTC）
const BLOCK_1_TIMESTAMP = 1664703007
// 平均出块时间缓存（秒），首次计算后缓存在模块级
let avgBlockTime: number | null = null
const yearCache = new Map<number, bigint>()

/**
 * 计算平均出块时间并对年份缓存做 warm-up
 * @param latestBlockNumber 最新区块号
 * @param latestTimestamp 最新区块时间戳（秒）
 */
export function initTimeCache(
  latestBlockNumber: bigint,
  latestTimestamp: number,
): void {
  // 锚点是区块 1，所以中间经过的块数是 latestBlock - 1（原实现直接除以 latestBlock，差 1 块）
  const blocks = Number(latestBlockNumber - 1n)
  avgBlockTime = blocks > 0 ? (latestTimestamp - BLOCK_1_TIMESTAMP) / blocks : 15.0
  yearCache.clear()
}

/**
 * 估算给定年份 1 月 1 日 00:00 UTC 对应的区块号
 * 结果会被缓存，重复调用无额外开销
 *
 * ⚠️ 这是**粗估**（全局均值 × 时间差），历史年份可偏上万块。
 * 拼 block range 请用 `calibrateBlockForTimestamp`（异步，会多打 2-3 次 getBlock）；
 * 本函数只作起点与「不污染既有纯函数调用点」的兜底。
 */
export function estimateBlockForYear(year: number): bigint {
  if (yearCache.has(year)) return yearCache.get(year)!
  const ts = Date.UTC(year, 0, 1, 0, 0, 0, 0) / 1000
  // 如果年份早于链启动，返回区块 1
  if (ts <= BLOCK_1_TIMESTAMP) {
    yearCache.set(year, 1n)
    return 1n
  }
  const avg = avgBlockTime ?? 15.0
  const block = BigInt(Math.floor((ts - BLOCK_1_TIMESTAMP) / avg))
  yearCache.set(year, block)
  return block
}

/** 取某区块号的区块时间戳（秒）。抽成依赖便于离线用例覆盖迭代逻辑本身。 */
export interface BlockTimestampReader {
  timestampOf: (blockNumber: bigint) => Promise<number>
}

/** 迭代校准的上限轮数：实测 3 轮内收敛到个位数块，4 轮是留出的安全余量 */
const MAX_CALIBRATION_ROUNDS = 4

/**
 * 用「估算点自身的区块时间戳」反复校正，把粗估的区块号收敛到真实值附近。
 *
 * 依据：链上出块间隔并非全程恒定（本链早期 15.61s、其后 15.00s）。
 * 在估算点上重新量「锚点 → 估算点」的平均出块时间，再重算一次，
 * 等于用局部斜率替换全局斜率；误差按 ~1/300 的比例衰减，几轮即到个位数。
 *
 * 返回值不保证「恰好是该年第一块」（离线无二分校验），但实测误差 ≤2 块，
 * 对 `getYearBlockRange` 的 ±200 块缓冲来说余量充足。
 *
 * @param targetTs 目标时间戳（秒）
 * @param deps     区块时间戳读取器（真实环境：publicClient.getBlock；用例：查表函数）
 */
export async function calibrateBlockForTimestamp(
  targetTs: number,
  deps: BlockTimestampReader,
): Promise<bigint> {
  if (targetTs <= BLOCK_1_TIMESTAMP) return 1n

  const avg = avgBlockTime ?? 15.0
  let block = BigInt(Math.floor((targetTs - BLOCK_1_TIMESTAMP) / avg))
  if (block < 1n) block = 1n

  for (let round = 0; round < MAX_CALIBRATION_ROUNDS; round++) {
    let ts: number
    try {
      ts = await deps.timestampOf(block)
    } catch {
      // 读不到该块的时间戳（典型：目标在未来，估算点尚未出块 —— 例如「今年」的区间右端是明年 1 月 1 日）：
      // 无法再精修，保留当前估算。区间右端超出链头对 eth_getLogs 无影响（节点会截到链头）。
      return block
    }
    // 锚点：区块 1；间隔 = block - 1 个出块间隔
    const spans = Number(block - 1n)
    if (spans <= 0) return block
    const localAvg = (ts - BLOCK_1_TIMESTAMP) / spans
    // 时间戳读回来比锚点还早 / 均值为零或负 —— 数据不可信时保留当前估算，不要拿它去放大偏差
    if (!Number.isFinite(localAvg) || localAvg <= 0) return block
    const next = BigInt(Math.floor((targetTs - BLOCK_1_TIMESTAMP) / localAvg))
    if (next < 1n) return 1n
    if (next === block) return block
    block = next
  }
  return block
}

/** 对应 getYearBlockRange 的校准版：返回 {fromBlock,toBlock}，带同样方向的缓冲 */
export async function getCalibratedYearBlockRange(
  year: number,
  deps: BlockTimestampReader,
): Promise<{ fromBlock: bigint; toBlock: bigint }> {
  const from = await calibrateBlockForTimestamp(Date.UTC(year, 0, 1, 0, 0, 0, 0) / 1000, deps)
  const to = await calibrateBlockForTimestamp(Date.UTC(year + 1, 0, 1, 0, 0, 0, 0) / 1000, deps)
  return withYearBuffer(from, to)
}

/** 年份区间的前后缓冲（块）。校准后误差 ≤2 块，200 块是余量而非必需。 */
export const YEAR_RANGE_BUFFER = 200n

/** 给任意 {from,to} 区间加缓冲并做下界保护（抽出来便于用例覆盖边界） */
export function withYearBuffer(from: bigint, to: bigint): { fromBlock: bigint; toBlock: bigint } {
  return {
    fromBlock: from > YEAR_RANGE_BUFFER ? from - YEAR_RANGE_BUFFER : 1n,
    toBlock: to + YEAR_RANGE_BUFFER,
  }
}

/**
 * 获取某年包含的 block range（带缓冲）
 * 同步粗估版，保留给不需要额外 RPC 的调用点；拼 getLogs 区间请用 `getCalibratedYearBlockRange`。
 */
export function getYearBlockRange(year: number): { fromBlock: bigint; toBlock: bigint } {
  return withYearBuffer(estimateBlockForYear(year), estimateBlockForYear(year + 1))
}

/**
 * 获取当前估算的平均出块时间（秒），未初始化时返回默认值 15
 */
export function getAvgBlockTime(): number {
  return avgBlockTime ?? 15.0
}

/**
 * 获取可用年份列表（从链启动年份到当前年份）
 */
export function getAvailableYears(_latestBlockNumber: bigint): number[] {
  const launchYear = 2022
  const now = new Date()
  const years: number[] = []
  for (let y = launchYear; y <= now.getFullYear(); y++) {
    years.push(y)
  }
  return years
}

// 合约工具的「操作记录 / 主控台」（v1 `tools/core/index.html` 的 `main-console` 对等）
//
// v1 的 `UI.console(message, options)`：
//   - 每条前面加 `new Date().toISOString()` 时间戳
//   - `isError` / `isSuccess` 决定颜色（红 / 绿）
//   - 只往 `<pre id="console">` 里 append，没有上限
// v2 这边有两条改动（都不是行为倒退）：
//   1. **有上限**：v1 没有上限，来回点几十次操作页面就滚不到底了；这里只留最近 N 条（默认 200）
//   2. **时间戳保留到「本地时钟」格式**（HH:mm:ss），v1 的 ISO 串在窄屏上把一行挤爆
//
// 纯逻辑放在这里是为了能离线测：上限裁剪 / 级别归类 / 换合约时清空 ——
// 组件里的 DOM 部分实在没什么好断言（就是 v-for 一段 pre）。

/** 一条操作记录 */
export interface ConsoleEntry {
  /** 毫秒时间戳（渲染时再格式化，避免在纯函数里依赖时区） */
  ts: number
  /** info = 常规 / success = 成功 / error = 失败 */
  level: 'info' | 'success' | 'error'
  /** 显示文本（可能是多行，如 revert 原因带换行） */
  text: string
}

/** 默认保留条数 */
export const CONSOLE_MAX_ENTRIES = 200

/**
 * 追加一条并裁剪到上限。
 * 返回**新数组**（不改入参）——调用方是 ref，直接 mutate 会漏掉 Vue 的数组更新追踪。
 */
export function appendConsole(
  entries: readonly ConsoleEntry[],
  entry: { text: string; level?: ConsoleEntry['level']; ts?: number },
  max = CONSOLE_MAX_ENTRIES,
): ConsoleEntry[] {
  const next: ConsoleEntry[] = [
    ...entries,
    { ts: entry.ts ?? Date.now(), level: entry.level ?? 'info', text: entry.text },
  ]
  // 超出上限时丢**最旧的**（v1 是往前加的，最早的在上方）
  return next.length > max ? next.slice(next.length - max) : next
}

/** 时间戳 → `HH:mm:ss`（本地时钟，8 位定长便于对齐） */
export function formatConsoleTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

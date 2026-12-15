<script setup lang="ts">
// 合约工具的操作记录（v1 `tools/core/index.html` 的 `main-console` 对等）
//
// v1 的 Console 面板记录：初始化连接、每次读写调用、成功/失败。v2 的重点状态
// （交易状态、receipt 字段、revert 原因）已经在右侧面板里逐项展示，这块只补
// v1 的「连续操作留痕」：反复试参数时能回头看前几次的结果是什么。
//
// 刻意不加「清空」以外的交互（v1 也没有）——它不是日志查看器，只是操作回执。

import { formatConsoleTime, type ConsoleEntry } from '../utils/contract-console'

defineProps<{ entries: readonly ConsoleEntry[] }>()
</script>

<template>
  <section class="ct-console">
    <header class="ct-console-head">
      <h3>🖥️ 操作记录</h3>
      <span class="ct-console-hint">最近 {{ entries.length }} 条</span>
    </header>
    <p v-if="entries.length === 0" class="ct-console-empty">还没有操作。选一个函数执行后，过程和结果会记在这里。</p>
    <div v-else class="ct-console-body">
      <p
        v-for="(entry, i) in entries"
        :key="`${entry.ts}-${i}`"
        class="ct-console-line"
        :class="`is-${entry.level}`"
      >
        <span class="ct-console-time">{{ formatConsoleTime(entry.ts) }}</span>
        <span class="ct-console-text">{{ entry.text }}</span>
      </p>
    </div>
  </section>
</template>

<style scoped>
.ct-console {
  margin-top: 20px;
  border: 1px solid var(--jv-border);
  border-radius: var(--jv-radius-md);
  background: var(--jv-bg-surface);
  overflow: hidden;
}
.ct-console-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 14px; background: var(--jv-bg-subtle);
}
.ct-console-head h3 { margin: 0; font-size: 0.9rem; color: var(--jv-text-primary); }
.ct-console-hint { color: var(--jv-text-muted); font-size: 0.78rem; }
.ct-console-empty { margin: 0; padding: 14px; color: var(--jv-text-muted); font-size: 0.85rem; }
.ct-console-body { max-height: 220px; overflow-y: auto; padding: 8px 14px; font-family: var(--jv-font-mono); font-size: 0.78rem; }
.ct-console-line { margin: 0 0 4px; display: flex; gap: 10px; line-height: 1.6; }
.ct-console-time { flex-shrink: 0; color: var(--jv-text-muted); }
.ct-console-text { white-space: pre-wrap; word-break: break-all; color: var(--jv-text-secondary); }
.ct-console-line.is-success .ct-console-text { color: var(--jv-success); }
.ct-console-line.is-error .ct-console-text { color: var(--jv-error); }
</style>

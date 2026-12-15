<script setup lang="ts">
// 地址页的「合约源码 + 一致性验证」区（v1 `addressInfo.html:336-470` 对等）
//
// v1 在地址页内嵌这块，条件是 `deploymentInfo || sourceCode`（即该地址在部署清单里）。
// v2 此前只有 `/contracts` 注册目录里有 ContractDeployment / ContractSourceVerify，
// 地址页完全没有入口 —— 能力在，位置不在，对等判据看的是「用户能看到的那个视图」。
//
// 本组件只做三件 v1 也做的事：
//   1. 「显示/隐藏合约源代码」开关（默认收起：源码几万行，展开就把页面撑爆）
//   2. 源码显示 + 复制 + 下载（v1 有 copySourceCode / downloadSourceCode）
//   3. 嵌入「用源码验证合约」（`ContractSourceVerify`，纯本地 solc 比对）
//
// 刻意不做的：
//   - 不在地址页做「部署档案 / 只读代码核验」——那是 v2 在 /contracts 里更完整的实现，
//     地址页是浏览场景，堆两份一样的核验按钮只会让页面更难读。
//   - 不在清单外地址显示任何东西（v1 同样 `ng-if="deploymentInfo || sourceCode"`）：
//     没有清单就拿不到编译器版本 / optimizer / 构造参数，给个空开关是假承诺。

import { computed, ref, watch } from 'vue'
import { NButton, NTag } from 'naive-ui'
import type { Address } from 'viem'
import { findManifestByAddress } from '../contracts/deployment-manifest'
import ContractSourceVerify from './ContractSourceVerify.vue'

const props = defineProps<{ address: Address }>()

const manifest = computed(() => findManifestByAddress(props.address))
const expanded = ref(false)
const source = ref<string | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const copied = ref(false)

async function loadSource() {
  const entry = manifest.value
  if (!entry) return
  loading.value = true
  loadError.value = null
  try {
    // 与 ContractSourceVerify 同源：清单里的 sourceFile 就是 public/contracts/ 下的文件名
    const res = await fetch(`./contracts/${entry.sourceFile}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    source.value = await res.text()
  } catch (e) {
    source.value = null
    loadError.value = `无法加载源代码文件：${(e as Error).message || String(e)}`
  } finally {
    loading.value = false
  }
}

function toggle() {
  expanded.value = !expanded.value
  // 首次展开才拉源码：几万行的文件不该在页面加载时就下载
  if (expanded.value && source.value === null && !loading.value) loadSource()
}

async function copy() {
  if (!source.value) return
  try {
    await navigator.clipboard.writeText(source.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch {
    // 剪贴板权限被拒：不假装成功（v1 也没做降级提示，这里至少不撒谎）
    copied.value = false
  }
}

function download() {
  if (!source.value || !manifest.value) return
  const blob = new Blob([source.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = manifest.value.sourceFile
  a.click()
  URL.revokeObjectURL(url)
}

// 地址页会复用同一实例（地址切换），源码必须跟着清掉，否则会显示上一个合约的代码
watch(() => props.address, () => {
  source.value = null
  loadError.value = null
  copied.value = false
  expanded.value = false
})
</script>

<template>
  <!-- 清单外地址：什么都不渲染（v1 同：ng-if="deploymentInfo || sourceCode"） -->
  <div v-if="manifest" class="src-section">
    <h3 class="src-head">
      <NButton size="small" @click="toggle">{{ expanded ? '隐藏' : '显示' }}合约源代码</NButton>
      <span class="src-meta">
        {{ manifest.tag }}
        <NTag size="small" type="success" :bordered="false">mainnet</NTag>
      </span>
    </h3>

    <template v-if="expanded">
      <p v-if="loading" class="src-note" role="status">正在加载源代码…</p>
      <p v-else-if="loadError" class="src-error" role="alert">{{ loadError }}</p>
      <div v-else-if="source" class="src-card">
        <div class="src-card-head">
          <span class="src-file">
            合约文件：<code>{{ manifest.sourceFile }}</code>
            <NTag size="small" :bordered="false">{{ manifest.key }}</NTag>
          </span>
          <span class="src-actions">
            <NButton size="tiny" @click="copy">{{ copied ? '已复制' : '复制' }}</NButton>
            <NButton size="tiny" @click="download">下载</NButton>
          </span>
        </div>
        <pre class="src-pre"><code>{{ source }}</code></pre>
        <div class="src-card-foot">
          合约地址：<code>{{ manifest.address }}</code>
        </div>
      </div>
      <p v-else class="src-note">无法找到源代码文件：{{ manifest.sourceFile }}</p>
    </template>

    <!-- 「用源码验证合约」始终可用：不需要先把源码渲染出来（它自己会拉） -->
    <ContractSourceVerify :address="address" />
  </div>
</template>

<style scoped>
.src-section { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--jv-border); }
.src-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 12px; font-size: 0.95rem; }
.src-meta { display: inline-flex; align-items: center; gap: 8px; color: var(--jv-text-muted); font-size: 0.85rem; font-weight: 400; }
.src-note { color: var(--jv-text-muted); font-size: 0.85rem; margin: 8px 0; }
.src-error { color: var(--jv-error); font-size: 0.85rem; margin: 8px 0; }
.src-card { border: 1px solid var(--jv-border); border-radius: var(--jv-radius-md); overflow: hidden; }
.src-card-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 10px 14px; background: var(--jv-bg-subtle); font-size: 0.85rem;
}
.src-file { display: inline-flex; align-items: center; gap: 8px; color: var(--jv-text-secondary); }
.src-actions { display: inline-flex; gap: 8px; }
.src-pre { margin: 0; max-height: 420px; overflow: auto; padding: 12px; font-size: 12px; line-height: 1.55; background: var(--jv-bg-surface); color: var(--jv-text-primary); }
.src-card-foot { padding: 8px 14px; border-top: 1px solid var(--jv-border); color: var(--jv-text-muted); font-size: 0.8rem; word-break: break-all; }
</style>

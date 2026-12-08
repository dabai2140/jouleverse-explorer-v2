# 合并顺序陷阱：#109 的 component-gate 与它要检查的组件

**发现日期**：2026-12-08
**验证方式**：`scripts/merge-ladder.mjs --full`（14 级阶梯，每级真跑 build + vitest）
**结论**：**#109 必须排在 #102 / #106 / #107 / #113 之中最早的那一个之前合入，否则它自己的门禁会红。**
更准确地说：#109 单独合入时绿，合完别的 PR 后红——这是**顺序问题，不是 #109 的代码问题**。

---

## 一、现象

阶梯跑到第 10 级（#109 feat/1201-daily）时 `vitest` 红，而 `--until 109` 单独合入时：

```
Tests  489 passed (489)      ← #109 单独合入，全绿
```

排在它前面 9 个 PR 之后：

```
Tests  2 failed | 1025 passed (1027)
FAIL tests/component-gate.spec.ts > src/components 下被使用的组件必须至少有一个 spec 直接引用它
  ContractSourceVerify.vue / CryptoJunksWall.vue / JnsEndorse.vue / JnsMintPanel.vue
FAIL tests/component-gate.spec.ts > 已补上测试的组件必须从 ALLOWLIST 移除
  CoreAssetsPanel.vue 已有 spec 引用，请从 ALLOWLIST 中删除
```

## 二、根因

`component-gate.spec.ts`（#109 带来）的判据是：

> `src/components/` 下**被任何视图/组件使用**的每个 `.vue`，必须有至少一个 spec 直接 import 它，
> 否则必须写进 `ALLOWLIST` 并说明原因。

它扫的是**当前工作树里的组件目录**，不是「这个 PR 关心的那几个」。
所以：

- **#109 单独合入时**：那 4 个组件还不存在 → 扫描不到 → 绿。
- **#102 带来 `JnsEndorse.vue` / `JnsMintPanel.vue`**（打赏 / owner-only mint）
  **#106 / #103 带来 `CryptoJunksWall.vue`**
  **#107 带来 `ContractSourceVerify.vue`**
  这些组件进来了，但**它们的 spec 不在任何已合入的 PR 里**——只在 #113 里。
  → `component-gate` 立刻红。

四个组件对应的 spec（实测确认，只存在于 `merge/1207-stack`）：

| 组件 | 带来的 PR | spec（只在 #113） |
|---|---|---|
| `JnsEndorse.vue` | #102 | `tests/jns-endorse-view.spec.ts` |
| `JnsMintPanel.vue` | #102 | `tests/jns-mint-panel.spec.ts` |
| `CryptoJunksWall.vue` | #103 / #101 | `tests/cryptojunks-wall-view.spec.ts`、`tests/core-assets-panel-view.spec.ts` |
| `ContractSourceVerify.vue` | #107 | `tests/contract-source-verify-view.spec.ts` |

`CoreAssetsPanel.vue` 那条是另一回事：#101 给它加了组件级 spec（`core-assets.spec.ts` 从「读源码做正则」
变成真正 mount），于是 `ALLOWLIST` 里那条豁免**必须**删掉，否则门禁判「清单腐烂」。
这是 #109 的 ALLOWLIST 与 #101 的改动之间的语义互斥——和 12-07 记的
`chain-badge-view.spec.ts` × #104 是同一类：**改不同文件、git 能自动合、语义打架**。

## 三、三种可行解（按推荐顺序）

### 方案 A（推荐）：把 #113 里那四个 view spec 拆成独立 PR，先合

#113 是一整条 70 commit 的合并栈，不该当功能 PR 合。但它里面**有四个真正的资产**：
组件级 view spec。这四个 spec 应该在 #102 / #103 / #107 之后、#109 之前落地。

做法：从 `merge/1207-stack` 摘出那 4 个 spec 文件 + 必要的 fixtures，开一个
`test(p5): 补 4 个组件级 view spec（JnsEndorse / JnsMintPanel / CryptoJunksWall / ContractSourceVerify）`，
排在 #109 之前合。

⚠️ 摘的时候要注意：这些 spec 可能是对着「四个组件同时存在」的树写的，
单独摘出来可能 import 到尚未合入的东西。**摘完必须单独跑一遍这 4 个 spec。**

### 方案 B：把 #109 排到最前面合

实测 `#109 单独合入 → 489 passed`，绿。

但**位置很窄**：`component-gate` 会扫整棵 `src/components`，#101 一进来就
给 `CoreAssetsPanel` 补了组件级 spec，使 #109 的 ALLOWLIST 条目失效
（上面那条「清单腐烂」断言）。而 #109 自己不带那 4 个 view spec。

**已两两实测**（`--branches feat/p5-2-address-assets feat/1201-daily --full`）：
#101 单独 ✅ → #109 叠加后 ❌ `vitest`。
所以「#109 必须在 #101 之前」是有实测支撑的，不是从第 10 级错误信息推的。

即便如此，方案 B 也没解决根本问题：#102 带组件进来时，如果没有对应 spec，门禁还是会红。

### 方案 C：先合 #113，把 4 个 spec 一起带进来

最省事，但 #113 是 70 commit / 161 文件 / +41255 −342 的合并栈，
把它当功能 PR 合进去会让主线历史不可读。**不推荐**，除非决定放弃可读历史。

## 四、这条发现本身的价值

12-07 的结论是「git 说 clean ≠ 合起来能跑」。今天补上的是它的**时序版本**：

> **能跑 ≠ 任何顺序都能跑。** 一个 PR 的门禁若依赖于「别处的工作」，它的合入位置就成了正确性条件。

而这类依赖**完全不可见**：
- #109 的 CI 绿（相对旧基线，那 4 个组件还不存在）
- git 说 `mergeable: clean`（没有文本冲突）
- 只有「按某个顺序真的合一遍再跑测试」才会暴露

这也解释了为什么 14 个 PR 攒着没人合会越来越难合：
**每加一个 PR，就可能给已有 PR 的门禁加一条新的隐式依赖**，
而没有人知道下一个合进去会触发谁的断言。

## 五、当前建议的合入顺序（据 12-08 实测）

```
#99  → #100 → #101 → [#113 里摘出的 4 个 view spec] → #109
     → #102 → #103（解 add/add 冲突）→ #104 → #105 → #106 → #107
     → #110 → #111 → #112（解 App.vue 冲突）
```

- **#103 / #112 必须手工解冲突**（见 `docs/pr-merge-playbook.md`）
- **#113 本身不建议合**，只作为「4 个 view spec」的来源
- 每合一步跑 `node scripts/merge-ladder.mjs --fast` 复核

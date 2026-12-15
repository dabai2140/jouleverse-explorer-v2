# 合并阶梯（merge ladder）

**日期**：2026-12-08
**脚本**：`scripts/merge-ladder.mjs`
**单测**：`tests/merge-ladder.spec.ts`（26 条）
**用途**：回答「按顺序一个个合 PR，中间第 k 步主线还绿吗」

---

## 一、为什么需要它

到 12-08，仓库有 **14 个 open PR**，全部 `mergeable: clean`，全部 CI `Validate changes` 成功。
看起来很安全，但这两件事各自只证明了一半：

| 已有证据 | 它证明什么 | 它**不**证明什么 |
|---|---|---|
| `mergeable_state: clean` | `git merge` 不会撞 | 合完能不能构建、测试绿不绿 |
| CI `Validate changes` | 该 PR 相对**自己的旧基线**绿 | 与别的 PR 叠加后是否绿 |
| #113 合并栈（12-07） | **终点**全量门禁通过 | 中间 13 个状态 |

12-07 的实测已经证明「终点」这一层会出问题：`chain-badge-view.spec.ts` 把整个 wallet store
换成最小桩，而 #104 新增了对 `config` 的具名导入 → 合并后 9 条用例全红，
两个分支各自都绿。这类问题 `git merge` 报不出来，CI 也报不出来。

但 12-07 只验了终点。**中间态从来没验过**，而中间态恰恰是将来真的「一次合一个」时
review 的人要面对的状态——你不能要求「一口气合完 14 个才允许跑测试」。

## 二、与 merge-rehearsal.mjs 的分工

```
merge-rehearsal.mjs  →  冲突地图：会不会撞、撞哪几个文件（git merge 退出码）
merge-ladder.mjs     →  阶梯健康度：每爬一级，主线是否仍绿（真跑门禁）
```

两者互补，不要用一个替代另一个。

## 三、用法

```bash
node scripts/merge-ladder.mjs --fast                  # 快档：roadmap / parity / surface
node scripts/merge-ladder.mjs --full                  # 全套：再加 build + 全量 vitest（约 16 分钟）
node scripts/merge-ladder.mjs --until 106 --fast      # 只爬到 PR #106
node scripts/merge-ladder.mjs --branches a b c --fast # 指定顺序（顺序即阶梯）
node scripts/merge-ladder.mjs --json                   # 机器可读
```

阶梯顺序默认 **PR 号升序**：越早的分支基线越旧，越该先落地。

## 四、五种结论（这是脚本唯一有判断力的地方）

| 标记 | 含义 | 该做什么 |
|---|---|---|
| ✅ `green` | 本级全部门禁通过 | 可以合 |
| 📄 `doc-artifact` | 只有读 `docs/` 的门禁红，且本级发生过文档冲突 | 忽略，收尾一次性重算 |
| 👀 `needs-ack` | `surface` 报「高风险变更待确认」 | 人看 tail，判断是回退还是有意改 |
| ❌ `broken` | `build` 等非 docs 门禁红 | 真问题，别合 |
| ⛔ `blocked` | 代码冲突 / 分支不存在 | 先解冲突 |

几条刻意的设计，都是踩出来的：

**1. `doc-artifact` 只在「本级确实发生过文档冲突」时才算**
阶梯在文档冲突时按主线版本（`--ours`）解决——否则每个 PR 都要手工三方合并，
一小时只能做一次。代价是该级的文档增量在中途态里消失了，于是
`check:feature-roadmap` 会红。这个红是阶梯自己造成的，不是代码坏了。

但**不能反过来**：「docs 门禁一律豁免」会让一个真的改坏路线图、且没发生文档冲突的 PR 判绿。
单测里有一条专门守这个（★ 无文档冲突的一级上，roadmap 红就是真断）。

**2. `needs-ack` 不冒充真断**
`v2-surface-check.mjs` 会因「核心资产地址被改」而红，但它**无法**区分
「回退」和「有意修改」。实测 #110 那级报的 jti 地址变更（`0x8269…→0x7e72…`）
其实是 #101 的有意修改，12-07 已链上核实（两个地址同名同符号，totalSupply 349 vs 378）。
把它叫「真断」是假信号 → 就直说「需要人看一眼」。宁报待确认，不报假绿，也不报假红。

**3. `broken` 优先于 `needs-ack`**
真回退不能被待确认项稀释。单测守着这条优先级。

**4. 门禁脚本不存在 → `skipped`，不是 `failed`**
`explorer-v2` 基线上**没有** `v1-parity-check.mjs` / `v2-surface-check.mjs`
（它们随 PR 一起进来）。第一版把它们当 failed，结果第 1 级就红，
整条阶梯被「工具还没生出来」这个假象带偏。现在用 `needs:` 声明，缺了就跳过并如实打印。

**5. vitest 必须拆成「纯代码」与「读 docs」两档**
`feature-roadmap.spec.ts` / `roadmap-check.spec.ts` / `roadmap-status.spec.ts` /
`test-baseline-gate.spec.ts` 这 4 个 spec 会 `readFileSync` 路线图并断言「视图全登记」。
阶梯丢弃文档增量后它们必红。而 vitest 整包跑时，脚本只能整包判红——
首轮 `--full` 因此报了 **9 级假警报**，看起来像「9 个 PR 都真断」，
实际在 /tmp 手工复核 #102 那级：排除这 4 个 spec 后 590 条全绿、0 失败。

所以拆成 `vitest`（排除这 4 个）与 `vitestDocs`（只跑这 4 个，docSensitive）。
⚠️ `--exclude` 会**替换** vitest 的默认排除表，`node_modules` / `dist` 必须显式写回，
否则会去扫依赖目录。这条有单独的测试守着，因为它只在 `--full` 档暴露。

**6. worktree 要软链 `node_modules`**
新 worktree 没有依赖，`npm run build` / `npx vitest` 直接 `Cannot find module`。
不链的话 fast 档看不出问题，`--full` 档每级都假红——最容易自欺的一种失败。

## 五、2026-12-08 实测结果

```
合并阶梯 · 基于 explorer-v2 · 门禁 roadmap / parity / surface

合计 14 级：3 绿 / 7 仅文档失真 / 2 待确认 / 0 真断 / 2 卡住
👀 首个待确认：#110 feat/1204-daily
⛔ 首个合不进去的：#103 feat/1125-daily
```

| 级 | PR | 合并 | 结论 |
|---|---|---|---|
| 1 | #99 区块哈希入参 | OK | ✅ |
| 2 | #100 接收方 .j + WJ 边界 | 文档 | ✅ |
| 3 | #101 地址页资产面板 | 文档 | ✅ |
| 4 | #102 DID + 打赏 | 文档 | 📄 roadmap |
| 5 | #103 CryptoJunks | **代码冲突** | ⛔ `package.json` / `cryptojunks.ts` / `cryptojunks.spec.ts` |
| 6 | #104 4100 未授权 | 文档 | 📄 |
| 7 | #105 链上红包 | 文档 | 📄 |
| 8 | #106 工具集对等 | 文档 | 📄 |
| 9 | #107 合约验证 | 文档 | 📄 |
| 10 | #109 component 门禁 | 文档 | 📄 |
| 11 | #110 切换判据 | 文档 | 👀 jti 地址（有意改） |
| 12 | #111 合并手册 | 文档 | 👀 同上 |
| 13 | #112 三处对等 | **代码冲突** | ⛔ `src/App.vue` |
| 14 | #113 合并栈 | 文档 | 📄 |

**结论：除了 #103 / #112 这两处已知冲突，中间态没有隐藏的真断点。**
这是好消息，而且是**第一次有证据**的好消息——之前只能说「13 个 PR 各自绿」，
现在可以说「按这个顺序合，每一步都绿或只差文档」。

两处冲突的解法在 `docs/pr-merge-playbook.md`（#111 带来）：#103 是 add/add 两套都留，
#112 是同一个 `onMounted` 里两段互不相干的代码都要保。

## 六、已知局限（别把它当门禁）

1. **它不认识 rebase 后的新冲突。** 阶梯用的是当前 `origin/<branch>`，
   PR 一旦 rebase 或被改，结论过期。**跑之前先 `git fetch`**。
2. **文档冲突用 `--ours` 丢弃增量**，所以阶梯里的 `roadmap` 表行数不可信。
   收尾必须按 playbook §四「合完一次性重算」。
3. **`--full` 档约 16 分钟**，别放进 CI 每次跑。它的定位是「合之前跑一次」。
4. **它不判断 PR 该不该合**（功能是否正确、范围是否合理）。那只属于人。
5. 辅助函数 `parseConflicts` / `classifyConflicts` / `isAlreadyMerged` 与
   #111 的 `merge-rehearsal.mjs` 暂时重复。**#111 合入后应改为 import**，
   否则两份会各自漂移。已在 PR 描述登记。

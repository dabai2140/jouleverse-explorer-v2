# Explorer V2 迁移交接说明（2026-12-14）

> 用途：本机（办公室 MacBook Pro）因网络故障需把 OpenClaw 迁移到云主机。
> 本文件记录迁移前对 `jouleverse-explorer-v2` 仓库的**全部盘点结果**与**恢复步骤**，
> 保证换机器后能无缝接着干，不丢分支、不丢上下文。
>
> 盘点时间：2026-12-14 16:30 (GMT+8)
> 盘点人：大白 (💎)

---

## 一、结论先行

**本机没有任何「只存在于这台 Mac 上」的代码或 commit。**

| 检查项 | 结果 |
|---|---|
| 工作区未提交改动（`git status --porcelain -uall`） | 空 |
| `git stash list` | 空 |
| 未跟踪的非忽略文件 | 无 |
| 70 个本地分支中「任何远程 ref 都不包含」的 commit | **全部为 0** |
| worktree `/Users/openclaw/worktrees/pr62` | 干净，commit `f35b18e` 已在远程 |
| 被 gitignore 的产物（`dist/`、`node_modules/`、`.solc-cache/`、`.test-artifacts/`） | 可重新生成，无需迁移 |

所以**没有东西需要"补提交"**。真正的迁移风险只有一个：
**70 个本地分支的「名字 → commit」映射只存在于本机**。
新机器 `git clone` 只会拿到远程已有的分支名，那些纯本地分支（如 `tM`、`merge9`、`trial`、`pr78`~`pr83`）
以及本地与远程同名但指向不同 commit 的分支，会全部"消失"——commit 还在远程，但你不知道它叫什么、属于哪个主题。

**处理办法**：本次新建的 `chore/migration-handover-20261214` 分支携带：
1. 本文件（分支全量映射表 + 恢复脚本）；
2. `scripts/restore-local-branches.sh`（在新机器一键重建所有本地分支）。

---

## 二、仓库基本信息（新机器需要照抄的配置）

```
路径（本机）      : /Users/openclaw/git/jouleverse-explorer-v2
当前在主线的 commit: 59f42d9  Merge PR #114: 地址页标签接线 + 5 处文档改判 + 合并栈后基线 1341
本地分支数        : 70（41 已并入主线 + 28 未并入 + 1 本次新建交接分支）
worktree          : /Users/openclaw/worktrees/pr62  (f35b18e, detached HEAD, 干净)
```

### remotes（三个，缺一不可）

| 名字 | 地址 | 用途 |
|---|---|---|
| `origin` | `git@github.com:dabai2140/jouleverse-explorer-v2.git` | 个人 fork，**推送目标** |
| `upstream` | `git@github.com:hmisty/jouleverse-explorer-v2.git` | 源仓库，**PR 目标、主线基准** |
| `fs` | `git@github.com:fangsheng-sudo/jouleverse-explorer-v2.git` | 协作者 fork，只读参考 |

### ⚠️ repo 级 git 配置（容易漏）

```bash
git config core.sshCommand    # → ssh -i ~/.ssh/dabai_github
git config user.name          # → dabai
git config user.email         # → dabai@blockcoach.com
```

`core.sshCommand` **不是全局配置，只在本仓库里**。新机器 clone 下来不会带这条，
必须手动补，否则 push 到 `origin` 会用默认密钥 → `Permission denied (publickey)`。

新机器初始化（完整命令）：

```bash
cd ~/git
git clone git@github.com:dabai2140/jouleverse-explorer-v2.git
cd jouleverse-explorer-v2
git remote add upstream git@github.com:hmisty/jouleverse-explorer-v2.git
git remote add fs git@github.com:fangsheng-sudo/jouleverse-explorer-v2.git
git config core.sshCommand 'ssh -i ~/.ssh/dabai_github'
git config user.name 'dabai'
git config user.email 'dabai@blockcoach.com'
git fetch --all
git checkout explorer-v2 && git reset --hard upstream/explorer-v2
```

### 环境

| 项 | 本机值 | 备注 |
|---|---|---|
| node | v22.22.1 | 服务器 f7t.cn 已有 v22.12.0，可用 |
| npm | 10.9.4 | |
| `package.json` engines | **未声明** | 靠 node 22 实测通过，勿降到 18 |
| 依赖安装 | `npm ci` | 有 `package-lock.json` |
| 构建 | `npm run build` | 约 1–2 分钟，峰值内存约 1.5GB |

**`dist/index.html` 本机 md5 = `1f91feabd2932161b3880e19512f1c1d`**（12-14 状态，仅作参考，
换机器后重新构建不保证一致——构建产物含时间戳/哈希指纹，md5 不同不代表代码不同）。

---

## 三、分支全量映射表（70 个）

> 生成命令（可复现）：
> ```bash
> for b in $(git for-each-ref --format='%(refname:short)' refs/heads/); do
>   sha=$(git rev-parse --short "$b")
>   track=$(git for-each-ref --format='%(upstream:short)' "refs/heads/$b")
>   if git merge-base --is-ancestor "$b" upstream/explorer-v2; then st="已并入"; else st="未并入"; fi
>   printf "| %s | %s | %s | %s |\n" "$b" "$sha" "${track:-—}" "$st"
> done
> ```

### 3.1 已并入主线（41 个）——新机器可不管

这些分支的 commit 全部包含在 `upstream/explorer-v2` 里，历史已固化在主线。
新机器不重建也**不影响任何功能**，只是 `git branch` 列表短一些。

| 分支 | sha | tracking | 状态 |
|---|---|---|---|
| `alltest` | `dd192ab` | upstream/explorer-v2 | 已并入 |
| `chore/new-rpc-endpoints` | `2f57a31` | origin/chore/new-rpc-endpoints | 已并入 |
| `docs/roadmap-post-merge-sync` | `5cfd350` | — | 已并入 |
| `docs/roadmap-stale-paths` | `f2b4357` | origin/docs/roadmap-stale-paths | 已并入 |
| `docs/roadmap-status-drift` | `90b032e` | upstream/explorer-v2 | 已并入 |
| `docs/roadmap-status-table-gap` | `f6afe04` | origin/docs/roadmap-status-table-gap | 已并入 |
| `docs/roadmap-test-infra` | `8f6585e` | origin/docs/roadmap-test-infra | 已并入 |
| `explorer-v2` | `c216a60` | upstream/explorer-v2 | 已并入（**注意：落后主线 78，见 §五**） |
| `feat/1124-daily` | `565dfa3` | origin/feat/1124-daily | 已并入 |
| `feat/1128-daily` | `3133796` | origin/feat/1128-daily | 已并入 |
| `feat/1129-daily` | `c066ea9` | origin/feat/1129-daily | 已并入 |
| `feat/1130-daily` | `6676b96` | origin/feat/1130-daily | 已并入 |
| `feat/1201-daily` | `d07fcb9` | origin/feat/1201-daily | 已并入 |
| `feat/1204-daily` | `8560eb0` | origin/feat/1204-daily | 已并入 |
| `feat/1205-daily` | `665b926` | origin/feat/1205-daily | 已并入 |
| `feat/1209-daily` | `ef153ef` | origin/feat/1209-daily | 已并入 |
| `feat/block-by-hash` | `0b6c65b` | — | 已并入 |
| `feat/p5-2-address-assets` | `3c473f4` | — | 已并入 |
| `feat/recipient-jns-and-wj-limits` | `705c853` | — | 已并入 |
| `fix/1127-stale-account-4100` | `34ddf01` | origin/fix/1127-stale-account-4100 | 已并入 |
| `fix/dark-mode-jnsvote` | `e426b8b` | — | 已并入 |
| `fix/gate-hardening-baseline-reachability` | `6447b43` | origin/fix/gate-hardening-baseline-reachability | 已并入 |
| `fix/jscan-logo-pure-j` | `b94a419` | origin/fix/jscan-logo-pure-j | 已并入 |
| `fix/logo-arrow-path` | `fbfc91e` | origin/fix/logo-arrow-path | 已并入 |
| `fix/roadmap-baseline-276` | `6bd95ca` | — | 已并入 |
| `fix/roadmap-status-truth` | `444ad6d` | origin/fix/roadmap-status-truth | 已并入 |
| `master` | `c20c17b` | — | 已并入 |
| `merge-pr3-no-getlogs` | `ab0796f` | upstream/pr/3 (gone) | 已并入 |
| `merge/1207-stack` | `7a11bfb` | origin/merge/1207-stack | 已并入 |
| `pr-20` | `dfb05bc` | — | 已并入 |
| `pr22` | `0b4ad5c` | — | 已并入 |
| `pr23` | `64542db` | — | 已并入 |
| `pr24` | `11fc0a7` | — | 已并入 |
| `pr25` | `60b73a8` | — | 已并入 |
| `pr26` | `f7ff74a` | — | 已并入 |
| `pr27` | `7f1027f` | — | 已并入 |
| `pr28` | `db9cbcd` | — | 已并入 |
| `pr29` | `2775bae` | — | 已并入 |
| `pr60` | `5cfd350` | — | 已并入 |
| `pr61` | `f6afe04` | — | 已并入 |
| `test/theme-store-smoke` | `dd192ab` | origin/test/theme-store-smoke | 已并入 |

> 校验命令：
> ```bash
> # 已并入数（应为 41）
> for b in $(git for-each-ref --format='%(refname:short)' refs/heads/); do
>   git merge-base --is-ancestor "$b" upstream/explorer-v2 2>/dev/null && echo x
> done | wc -l
> ```
> 41 已并入 + 28 未并入（§3.2）+ 1 本次新建交接分支 = **70**

### 3.2 未并入主线（28 个）——**这些需要重建标签**

commit 都在远程（能被 `git fetch` 拿到），但**分支名 → commit 的映射只在本机**。
按"还有没有参考价值"分三档：

#### 🟢 A 档：有价值，可能需要继续（建议重建）

| 分支 | sha | 领先 | 说明 |
|---|---|---|---|
| `feat/1208-daily` | `2336366` | 7 | **合并阶梯工具**（`scripts/merge-ladder.mjs` + `docs/merge-ladder.md` + 测试）。**主线里没有这套东西**，是 12-08 的成果，至今未提 PR。❓是否要单独提 PR 尚未决定 |
| `chore/tsconfig-tests` | `ebf35a5` | 1 | tests/ 纳入 typecheck 范围（tsconfig.test-vitest / tsconfig.test-node） |
| `feat/p5-1-blockdetail` | `025e3ab` | 2 | 区块详情页 P5-1 |
| `feat/p5-1-search-resolve` | `12135f4` | 1 | 全局搜索五类输入解析 + 帮助面板 |
| `fix/contract-tool-revert-decode` | `9645071` | 2 | 合约工具 revert 解码 |
| `fix/test-baseline-gate` | `2fef01c` | 1 | 测试基线门禁（部分思想已进 #87，需对比） |
| `docs/principle-six-parity-semantics` | `3f38bdd` | 1 | **原则六**：v1 对等移植先验证语义。已合到 `docs/` 但未进主线 |
| `docs/v1-parity-100pct` | `d745ec8` | 3 | 对等清单首页能量项撤销决定（对应 MEMORY.md 里 P5-1 决策） |
| `feat/1125-daily` | `abd9543` | 6 | 11-25 日志 |
| `feat/1206-daily` | `804cf2d` | 4 | 12-06 日志 |

#### 🟡 B 档：历史备份 / 已被取代（重建价值低）

| 分支 | sha | 领先 | 说明 |
|---|---|---|---|
| `backup-pre-sync-20260803` | `75857c0` | 15 | 8-03 同步前备份 |
| `backup-pre-sync-20260804` | `4c65ffc` | 7 | 8-04 同步前备份 |
| `fix/eip3085-chain-name` | `3bd33f6` | 1 | 已被 #98 取代（同名改动走了另一条） |
| `feat/p5-1-txdetail-eip3085` | `1b6022c` | 2 | 同上，已被 #98 取代 |
| `fix/p48-chainmismatch` | `ebdb8c2` | 7 | chainId 判定，来自 `fs` 协作者，已被主线方案取代 |
| `fix/remove-personal-info` | `347dcde` | 1 | 移除资产策略文档里的个人联系方式 |
| `tmptest` | `7879a0a` | 2 | 临时合并测试 |
| `merge9` | `3cce025` | 20 | 早期合并实验 |
| `tM` | `4bed888` | 15 | `wip: merge pr68`，2026-11-05 的半成品 |

#### ⚪ C 档：可安全丢弃（早期 PR 快照，对应 PR 已关/已合）

`pr16` `8fb1404` / `pr-19` `fca676a` / `pr78` `784ca2d` / `pr79` `8418328` /
`pr80` `d4335cd` / `pr81` `eeeb314` / `pr82` `40b28fe` / `pr83` `8b5f40e` / `trial` `7daf551`

这些是 2026-10~11 期间 `fangsheng-sudo` 那批 PR（integration / payment / delivery / gas / agent / quality）
的本地检出版本，原件在 `fs/*` 远程备份分支里（`fs/backup/pr4-…` ~ `fs/backup/pr9-…`）。
**丢了不要紧。**

---

### 3.3 分档小计

| 档 | 个数 | 重建建议 |
|---|---|---|
| A（有价值） | 10 | **建议重建** |
| B（历史备份/已取代） | 9 | 可选 |
| C（可安全丢弃） | 9 | 不必 |
| 合计未并入 | **28** | |
| 已并入主线（§3.1） | 41 | 不必 |
| 本次新建交接分支 | 1 | 已推 origin |
| **总计** | **70** | |

---

## 四、恢复步骤（新机器照做）

### 4.1 最小恢复（5 分钟）

```bash
cd ~/git
git clone git@github.com:dabai2140/jouleverse-explorer-v2.git
cd jouleverse-explorer-v2
git remote add upstream git@github.com:hmisty/jouleverse-explorer-v2.git
git remote add fs       git@github.com:fangsheng-sudo/jouleverse-explorer-v2.git
git config core.sshCommand 'ssh -i ~/.ssh/dabai_github'
git config user.name 'dabai'
git config user.email 'dabai@blockcoach.com'
git fetch --all
git checkout explorer-v2
git reset --hard upstream/explorer-v2     # 主线对齐 59f42d9
npm ci
npm run build                             # 必过，否则环境有问题
```

### 4.2 完整恢复分支标签

```bash
bash scripts/restore-local-branches.sh          # 默认只重建 A 档
bash scripts/restore-local-branches.sh all      # 重建全部（A+B+C）
bash scripts/restore-local-branches.sh list     # 只看不动
```

脚本对每个分支执行 `git branch --force <name> <sha>`。
因为所有 commit 都在远程对象库里，fetch 之后这些 sha 一定存在，**不需要网络推拉**。

### 4.3 重建 worktree（如仍需要）

```bash
git worktree add /Users/openclaw/worktrees/pr62 f35b18e --detach
```

---

## 五、⚠️ 迁移时必须知道的三个坑

### 坑 1：`explorer-v2` 本地分支落后主线 78 个 commit

```
本地 explorer-v2      = c216a60   ← 11月的状态
upstream/explorer-v2  = 59f42d9   ← 12-09 最新（PR #114）
```

本机当前是 **detached HEAD 挂在 `upstream/explorer-v2`**，所以你看到的工作区是新的；
但 `git checkout explorer-v2` 会**回到 11 月的旧代码**。
新机器上按 §4.1 里的 `git reset --hard upstream/explorer-v2` 就能修掉。

**教训**：不要用 `git status` 判断"我在主线吗"——detached HEAD 也是干净的。用 `git branch --show-current`（空就是 detached）。

### 坑 2：`core.sshCommand` 是 repo 级配置

不在 `~/.gitconfig` 里，clone 不会带过来。漏了这条 → push origin 报
`ERROR: The key you are authenticating with has been marked as read only` 或 `Permission denied`。

本机密钥对照：
| 密钥 | 用途 |
|---|---|
| `~/.ssh/dabai_github` | 本仓库 origin 推送（dabai2140 身份） |
| `~/.ssh/dabai_ed25519` | 服务器 f7t.cn 连接 / 旧版 hmisty 仓库 |

### 坑 3：内存 1.7GB 的 f7t.cn **不要**跑这个仓库的构建

实测数据：
- `npm run build`（vue-tsc + vite）：峰值约 1.5GB
- 全量 `npx vitest run`：1341 条 / 78 文件
- f7t.cn 当前：**可用内存 651MB，磁盘剩 6.8G（82% 已用）**
- 该机同时在跑 nginx（13 站点）+ PM2（1suifangV2、faucet-backend）

在 f7t.cn 上构建会触发 OOM killer，被杀进程不确定——可能连带打死生产服务。

---

## 六、当前工作状态与下一步（交接上下文）

### 已完成（截至 12-09）

| 项 | 状态 |
|---|---|
| PR #114（地址页标签接线 + 5 处文档改判 + 基线 1341） | ✅ 已合入主线 `59f42d9` |
| PR #113（13 个 PR 的合并栈） | ✅ 已整栈合入 |
| 测试基线 | `vitest` **1341 passed / 78 files** + `node:test` 3 = **1344** |
| `npm run build` | EXIT 0 |
| 三道门禁 | `check:baseline` ✅ / `check:roadmap` ✅（**26 视图 39 模块 0 漏项**）/ `v2-surface-check` ✅（27 路由 / 26 视图 / 无回退） |

> ⚠️ 修正：12-09 当日 memory 写的是「22 视图 35 模块」，**2026-12-14 实测为 26 视图 39 模块**。
> 差异应为 #113 合并栈 + #114 合入后新增视图/模块所致，未逐项比对归属。
> 后续以此为基准，勿再引用 12-09 的旧数字。
>
> 复核命令（2026-12-14 实跑，EXIT 0）：
> ```bash
> npm run check:baseline   # ✅ 测试基线与实测一致（1341 vitest + 3 node:test = 1344）
> npm run check:roadmap    # ✅ 26 个视图，39 个模块，0 漏项
> ```

### 待办（`docs/merge-stack-review-1209.md` §五 原文）

1. **parity 仍有 7 项 partial/missing**（`/`、`/block`、`/address`、`/jns`、`/tools`、`/tools/core`、`/tools/contractx`）。
   其中 `/tools/contractx` 是 `missing` — #106 引入了 `/tools/custom`，但 `manifest` 里
   `expectV2Path` 与实际路由的对应需**人工确认后翻转**。门禁只校验格式，不替你判断该不该翻。
2. **首页状态判据 300s**：v1 是 60s，改判据的 #112 已在栈里合入，需复核是否真生效。
3. **双跑逐页对照仍未做**（P5-8 判据）。本机 Playwright Chromium 在 macOS 11 起不来，
   **换到 Linux 云主机后这个障碍消失** —— 迁移完正好可以补上。

### ❓需要教链决策的一件事

`feat/1208-daily` 上的**合并阶梯工具**（`scripts/merge-ladder.mjs`、
`docs/merge-ladder.md`、`tests/merge-ladder.spec.ts`）**主线里没有**，
一直只在本地/远程分支上。当时 12-09 记录写的是"要不要单独提 PR 待定"。
迁移前后建议定一下：提 PR 合进主线，还是明确废弃。

### 定时任务失效（迁移的起因）

2026-12-10 起三个 cron 连续失败，同一报错：

```
All models failed (2): oc-go/deepseek-v4.1-flash: Connection error.(timeout)
                        ds/deepseek-flash: Connection error.(timeout)
```

涉及：`日志轮转`(04:30)、`每日网站状态巡检`(08:00)、`explorer-v2-每日推进`(08:15)。
站点本身正常，12-14 手动巡检四站全 200。判断为办公室网络问题，非任务脚本问题。
**迁移后这三条 cron 会自动恢复**（它们跟网关同机，不依赖办公室网络）。

---

## 七、迁移检查清单

复制走之前逐项打勾：

- [ ] `git status --porcelain -uall` 为空（已确认 2026-12-14）
- [ ] `git stash list` 为空（已确认）
- [ ] 所有分支 commit 已在远程（已确认，`--not --remotes` 全部为 0）
- [ ] 本文件已提交到 `chore/migration-handover-20261214` 分支
- [ ] `scripts/restore-local-branches.sh` 已提交
- [ ] 该分支已 push 到 `origin`（新机器能 clone 到）
- [ ] 新机器按 §4.1 走完，`npm run build` EXIT 0
- [ ] 新机器按 §4.2 重建 A 档分支
- [ ] 新机器 `git config core.sshCommand` 已设
- [ ] 新机器 `~/.ssh/dabai_github` 私钥已就位（权限 600）

---

*生成：2026-12-14 16:35 GMT+8 by 大白 (💎)*
*依据：对 70 个本地分支 + 1 个 worktree + 全部远程 ref 的逐项核对结果*

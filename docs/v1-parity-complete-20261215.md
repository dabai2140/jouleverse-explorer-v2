# Explorer V1 → V2 移植完成总结

**日期**：2026-12-15
**主线 commit**：`53d8a5b`（PR #118 merge）
**结论**：**v1 功能对等移植 100% 完成**，`check:parity` 输出「🔵 切换就绪」
**维护人**：大白（💎）

---

## 一、一句话结论

2026-11-17 教链定目标「v1 的全部功能 100% 移植到 v2」→ 2026-12-15 达成：

| 判据 | 结果 |
|---|---|
| v1 路由对等（13 条） | **full 13 / partial 0 / missing 0** |
| v1 工具页对等（4 个） | **full 4 / partial 0 / missing 0** |
| v2 存量功能未回退 | ✅ `check:surface` 通过（27 路由 / 26 视图 / 6 设计系统组件 / 11 资产 / 17 合约） |
| 测试基线 | **1394 passed / 83 files**（+ node:test 3 = 1397） |
| 主线状态 | 本地 = fork = upstream = `53d8a5b`，工作区 clean，open PR = 0 |
| 线上一致性 | `dist/index.html` 本地 md5 = 远端 md5 = `cac46166f1c5e06ff0eb66bc672cf312` |

**还差一步才能说「可以 302」**：P5-8 的第 3 条判据「v1/v2 双跑逐页人工对照」**仍未做**（见 §六）。
脚本能证明「路由在 / 字段齐 / 没回退」，证明不了「布局没塌 / 文案没错位 / 点得动」。

---

## 二、移植范围与交付

### 2.1 14 项对等单元（13 路由 + 4 工具页）

| # | v1 路由 | v2 路由 | 状态 |
|---|---|---|---|
| 1 | `/` | `/` | ✅ full |
| 2 | `/block/:blockId` | `/block/:number` | ✅ full |
| 3 | `/tx/:transactionId` | `/tx/:hash` | ✅ full |
| 4 | `/address/:addressId` | `/address/:address` | ✅ full |
| 5 | `/did/:jnsId` | `/did/:jnsId` | ✅ full |
| 6 | `/cryptojunks` | `/cryptojunks` | ✅ full |
| 7 | `/cryptojunks/page/:pageId` | 同左 | ✅ full |
| 8 | `/cryptojunks/page/:pageId/id/:junkId` | 同左 | ✅ full |
| 9 | `/redpacket` | `/redpacket` | ✅ full |
| 10 | `/redpacket/:redpacketId` | `/redpacket/:packetId` | ✅ full |
| 11 | `/jns/:jnsId` | `/jns/:name` | ✅ full |
| 12 | `/jnsvote` | `/jnsvote` + `/jnsvote/:id` | ✅ full |
| 13 | `/core/checkin` | `/core/checkin` | ✅ full |
| 14 | `/tools/index.html` | `/tools` | ✅ full |
| 15 | `/tools/core/index.html` | `/tools/contract/:key` | ✅ full |
| 16 | `/tools/contractx/index.html` | `/tools/custom` | ✅ full |
| 17 | `/tools/airdrop/merkle-proof-generator.html` | `/tools/merkle` | ✅ full |

> 工具页 4 个是 v1 的静态 html（不走 ngRoute），单独一组计数；routes 组 13 条，两组共 17 项。

### 2.2 按 P5 批次回顾

| 批次 | 内容 | 完成 |
|---|---|---|
| **P5-1 浏览基础对等** | 一键添加主网（EIP-3085）、全局搜索五类输入 + 帮助弹层、区块详情（确认数 / extraData / 输入数据 / **哈希入参**）、交易详情（区块哈希 / ABI 解码切换 / 地址标签 / 双单位） | 2026-11-21 |
| **P5-2 地址页对等** | 资产面板补 4 类（Planet / FlyingJ / JNSDAO V / CryptoJunks 墙，7→11 类）、新手加油 0.005 J、WJ 发送 / JNS 转移支持 `.j` | 2026-11-22 ~ 11-24 |
| **P5-3 JNS 对等** | `/did/:jnsId` DID 页、打赏 endorse（1/2/5/10 + 手动 ≤100 WJ）、owner-only mint 入口 | 2026-11-24 |
| **P5-4 CryptoJunks** | 全量浏览页三条路由、10000 枚分页、supply 状态、像素墙、静态统计表 | 2026-11-25 |
| **P5-5 链上红包** | 创建 / 抢 / 授权 / 取回，2000 WJ / 500 个上限、JTI 资格、复制分享 | 2026-11-28 |
| **P5-6 工具集对等** | 事件查询/订阅面板、补 5 个缺失合约（节点PoS / 投票权PoS / JTI2Config / JNSDAO多签 / ecofund1）、自定义 ABI 交互 `/tools/custom` | 2026-11-29 ~ 11-30 |
| **P5-7 合约验证** | 源码展示 + solc Web Worker 编译比对（4 档结论分开）、部署清单 21 条 | 2026-11-30 |
| **P5-8 切换就绪** | 对等清单门禁 + 存量面无回退门禁 + 切换方案 | 2026-12-04（清单）/ **2026-12-15（清单 100% 打勾）** |

**2026-12-15 收尾补的三处**（PR #118）：

1. **地址页 DID 身份条**（v1 `addressInfo.html:3-12`）—— v2 地址页只有一行纯文本域名，无头像、无 `/did` 入口（v1 是双向的）
2. **地址页合约源码区**（v1 `addressInfo.html:336-470`）—— `ContractSourceVerify` 只在 `/contracts` 有，地址页没入口（能力在、位置不在）
3. **合约工具操作记录**（v1 `tools/core` 的 main-console）—— 连续操作无留痕

同批还修了：
- **`/jns` 大小写特例**：v1 `gm.j → GM.j`、`nana.j → Nana.j`。v2 曾无条件 `.toLowerCase()`，而链上 `_nslookup` **区分大小写**（实测 `gm → 0`、`GM → 28`）→ `GM.j` / `Nana.j` 永远查不到；更危险的是 `WJ.TV` / `DC` / `MC` / `Bybit` / `Trader` 有**小写孪生域名**（不同 tokenId / 不同 owner），一律小写会静默返回**别人的域名**
- **`check:parity` 门禁盲区**：stale-missing 只扫 `routes` 不扫 `staticTools` → `/tools/contractx` 的 `expectV2Path=/tools/custom` 早已存在却永远停在 `missing`

---

## 三、明细：每一处「v1 有、v2 原本没有」都补了什么

### 3.1 首页 `/`

| 项 | v1 | v2 做法 |
|---|---|---|
| 一键添加主网 | `switchNetwork()`，`wallet_addEthereumChain`，认 `4902 \|\| -32603` | `utils/add-chain.ts`：切换优先，4902 / -32603 才添加；`-32603` 先探测 `eth_chainId` 再决定（比 4902 宽泛，不能无条件添加） |
| 网络状态判据 | 最新块龄 < 60s | 有推送 60s / 无推送 30s，另拆 `unknown`（取块失败不冒充离线） |
| 最新区块 / 稳定运行时间 / 快速链接 / 全局搜索 | 见 v1 `main.html` | 全有，搜索支持 5 类输入（`.j` / `j3…` / 40 位 hex / 66 位 tx / 区块号）+ 无法识别时帮助弹层 |
| 免费/保留能量合计 | v1 有（但语义与链上字段对不上） | ⛔ **不做**（教链 2026-11-19 定调，见 `MEMORY.md` 决策记录） |

### 3.2 区块 / 交易详情

- 区块详情：确认数 / extraData / 交易输入数据 / **区块哈希入参**（v1 `/#/block/:blockId` 同时接受高度与哈希）
- 交易详情：区块哈希行 / ABI 解码切换（12 份 ABI）/ 地址标签 / gasPrice 与手续费双单位

### 3.3 地址页 `/address/:address`

| 区块 | v1 | v2 |
|---|---|---|
| 顶部身份条 | JNS 头像 + description + DID 链接 | ✅ 2026-12-15 补（`utils/jns-profile.ts` + `_whois`） |
| 格式三态 | JVA / B32 / HEX | ✅ 且可切换 + 可选中（优于 v1） |
| 能量余额 + 新手加油 | J + wei 双单位 + 0.005 J 按钮 | ✅ |
| 资产 / 徽章 | 9 类 | ✅ **11 类**（J / WJ / JNS / POP / Core ID / JTI / JNSVote / Planet / FlyingJ / JNSDAO V / CryptoJunks 墙） |
| WJ unwrap / send | 支持 `.j` | ✅ `recipient-resolve.ts`；顺带补 v1 的数量边界（释放 0<x<100、转账 0<x≤2000） |
| 合约源码区 | 显示/隐藏 + 复制/下载 | ✅ 2026-12-15 补（`ContractSourceSection.vue`，默认收起、点开才 fetch） |
| 合约一致性验证 | solc 编译 + 去元数据比对 + 相似度 | ✅ `ContractSourceVerify.vue`，4 档结论分开 |
| 底部 DID / Core ID | 有 | ✅ |

### 3.4 JNS / DID

- `/did/:jnsId`：域名 → 绑定地址三态（`ok` / `unbound` / `notfound`）；不复刻 v1「把『未绑定地址』当地址编码」的空白页 bug
- `/jns/:name`：绑定/解绑、赠予（支持 `.j`）、打赏、owner-only mint、大小写特例（2026-12-15 修）

### 3.5 CryptoJunks / 红包

- CryptoJunks：三条路由、supply 状态、100 一页、64px 像素墙、金/灰标、稀有度 👑💎🌟、静态统计表；参照表编译进产物（不运行时 fetch v1）；**每页 1 个 multicall 而非 100 个独立 call**
- 红包：创建（≤2000 WJ / ≤500 个 + 授权）、信息、抢（幸运数字 + JTI 资格 + 每地址每包一次）、过期取回、复制分享

### 3.6 工具集

- `/tools/contract/:key`：12 → **17 个合约**（补 节点PoS / 投票权PoS / JTI2Config / JNSDAO多签 / ecofund1）
- 事件查询/订阅面板（按块号区间拉取，不扫全链；WS 实时）
- `/tools/custom`：粘贴 ABI（或 Hardhat artifact）+ 地址 → 函数列表 / 参数校验 / calldata / 只读查询，替代 v1 `contractx` 外链
- 操作记录（2026-12-15 补）：留最近 200 条（v1 无上限）

---

## 四、v2 超越 v1 的部分（不在对等清单，是新增）

| 视图 | 路由 | 说明 |
|---|---|---|
| `ContractRegistry` | `/contracts` | 生态合约注册目录 + 部署档案 + 只读代码核验 |
| `Validators` | `/validators` | 验证者 / 签名人目录（Clique signers 快照） |
| `ReceiptVerifier` | `/tools/receipt` | 链上交易核验与记录导出 |
| `NetworkReadiness` | `/tools/integration` | 生态接入清单与只读验收 |
| `Analytics` | `/tools/analytics` | 数据分析面板 |
| `Multisig` | `/tools/multisig` | 通用经典多签管理页 |
| `JnsDomains` | `/domains` | JNS 域名总览（全量浏览 + 筛选） |
| `JNSVoteProposalDetail` | `/jnsvote/:id` | 提案详情页 |
| `Blocks` | `/blocks` | 区块列表 |
| `ContractToolView` | `/tools/contract/:key` | 合约工具宿主页 |
| 设计系统 | — | 6 个组件（JvLoading / JvPageState / JvHashText / JvActionButton / JvStatusTag / JvAmount） |
| 门禁体系 | — | `check:roadmap` / `check:baseline` / `check:parity` / `check:surface` 四道 |

---

## 五、自动门禁（可复现）

```bash
cd ~/git/jouleverse-explorer-v2

npm run build          # EXIT 0（vue-tsc -b + vite build）
npm test               # vitest 1394 + node:test 3 = 1397
npm run check:roadmap  # 26 个视图，39 个模块，0 漏项
npm run check:baseline # 测试基线与文档一致
npm run check:parity   # 13/13 full + 4/4 full → 🔵 切换就绪
npm run check:surface  # v2 存量面无回退
```

2026-12-15 16:15 实测全部通过。

---

## 六、⚠️ 还差一步：双跑逐页人工对照（P5-8 第 3 条判据）

`docs/switchover-plan.md` §一 的三个硬前置：

| # | 前置 | 状态 |
|---|---|---|
| 1 | 对等清单 `missing` = 0、`partial` = 0 | ✅ **2026-12-15 达成** |
| 2 | v2 存量功能面无回退 | ✅ 通过 |
| 3 | **逐页双跑人工核对完成** | ❌ **未做** |

**为什么不能省**：脚本能证明「路由在 / 字段齐 / 没回退」，**证明不了**「布局塌了 / 文案错位 / 点不动」。
本机 Playwright 的 Chromium 在 macOS 11 起不来（迁移到 Linux 云主机后障碍消失；迁移 12-15 已决定暂缓）。

**建议做法**：22 个视图逐页对照 v1（`jscan.f7t.cn` 就在本机 47.95.200.73，与 jscan2 同机），
人工点一遍记录差异 → 写进 PR / 本文件追加节。

---

## 七、切换动作（尚未执行）

见 `docs/switchover-plan.md`。要点：

- `jscan.jnsdao.com`（v1 正式域名）解析在 **101.32.253.192**，不在我们这台 → 切换不是「改 DNS 了事」
- 需先在 47.95.200.73 上把 `jscan.jnsdao.com` 的 server_name 与证书起好（DNS-01 签发），再改 DNS
- 或者由持有 101.32.253.192 的人配合

**这三件事都还没做，也没人动过线上 DNS。**

---

## 八、明确不在移植范围（避免误解「100%」）

- SEO / SSR（v1 是纯 hash 静态站，v2 同为 hash 路由）
- Angular 1.x / Bower / jQuery / Bootstrap 3 技术栈复刻
- v1 遗留的 `:8503` / `:8505` 带端口 RPC 端点（2026-10-29 已统一废弃）
- 已注释掉的历史代码路径（如 v1 `addressInfo.html` 里 `<!-- -->` 的 JTI v1 / Planet 来源展示）
- 首页「免费/保留能量合计」（教链 2026-11-19 定调不做，v1 语义站不住）

**保留 v1 行为但不放宽**：JNS mint 仅合约 owner、红包 ≤2000 WJ / ≤500 个、WJ 发送 ≤2000 WJ、打赏 0<x≤100 WJ。

---

## 九、关键教训（本轮萃取）

1. **「门禁绿」不等于「清单对」** —— 清单 `lastVerified` 停在旧 commit 时，未打勾项必须重读代码复核，不能照抄旧 gaps
2. **PR 状态（`merged:false`）不能作为「代码是否在主线」的判据** —— 合并栈 PR 合入后原 PR 不会自动标 merged，一律查主线代码
3. **「能力在别处」不算对等** —— 对等判据看「v1 用户能看到那个视图的位置」
4. **遇「查不到」先链上实测** —— `_nslookup('gm')=0` / `'GM'=28`、`love.j` 的 tokenURI 里 `description` 才是域名，一条 RPC 胜过十行猜测
5. **改门禁/改基线必须同批改数字** —— #115 CI 红不是 flaky，是文档数字落后
6. **部署判定必须「先 build 再比 md5」** —— 12-15 发现线上 jscan2 停在三周前的产物（11-25 之后 75 个 commit / 62 个 src 文件未上线），此前一直报「无需部署」

---

*生成：2026-12-15 16:15 GMT+8 by 大白（💎）*
*依据：`check:parity` / `check:surface` / `check:baseline` / `npm test` 实测 + 逐项源码核对*

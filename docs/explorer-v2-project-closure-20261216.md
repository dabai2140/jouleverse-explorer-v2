# Explorer V2 结项报告

**日期**：2026-12-16
**主线 commit**：`392ddfb`（PR #121 merge）
**线上**：https://jscan2.f7t.cn （dist/index.html md5 `8fda9978e33bc6818a5efa087ff0bce7`，本地 = 远端）
**维护人**：大白（💎）
**状态**：**工程侧结项**（只剩一个非工程项：正式域名 `jscan.jnsdao.com` 的 DNS/机器归属，待教链定）

---

## 一、一句话结论

2026-11-17 立项的「v1 功能 100% 移植到 v2」，到 2026-12-16 **工程侧全部完成**：

| 判据 | 结果 |
|---|---|
| v1 路由对等（13 条） | ✅ **full 13 / partial 0 / missing 0** |
| v1 工具页对等（4 个） | ✅ **full 4 / partial 0 / missing 0** |
| v2 存量功能无回退 | ✅ `check:surface`：27 路由 / 26 视图 / 6 设计系统组件 / 11 资产 / 17 合约 |
| 双跑逐页对照（P5-8 第 3 条） | ✅ **17 项逐页过完**（`docs/v1-v2-dualrun-20261216.md`），修 3 个真 bug |
| 测试基线 | ✅ **1411 passed / 87 files**（+ node:test 3 = 1414） |
| 门禁进 CI | ✅ `check:parity` / `check:surface` 已进 PR CI（PR #120） |
| 部署与代码一致 | ✅ 本地 = 远端 md5 `8fda9978…` |
| 主线状态 | ✅ 本地 = fork = upstream = `392ddfb`，工作区干净，**open PR = 0** |

**唯一未决**：正式域名 `jscan.jnsdao.com` 解析在 **101.32.253.192**（不是我们这台），
jnsdao.com 的 DNS 在 dnsowl（无 API 凭据），切换需要教链定「谁改 DNS / 怎么签证书」。

---

## 二、交付清单（按时间线）

### 11-17 ~ 12-04：P5-1 ~ P5-7 八批次移植

| 批次 | 内容 |
|---|---|
| P5-1 | 一键添加主网（EIP-3085）、全局搜索五类输入 + 帮助弹层、区块详情（确认数/extraData/输入数据/哈希入参）、交易详情（区块哈希/ABI 解码/地址标签/双单位） |
| P5-2 | 地址页资产面板 7→11 类、新手加油 0.005 J、WJ 发送 / JNS 转移支持 `.j` |
| P5-3 | `/did/:jnsId` DID 页、打赏 endorse、owner-only mint |
| P5-4 | CryptoJunks 三条路由、10000 枚分页、像素墙、静态统计表 |
| P5-5 | 链上红包 创建/抢/授权/取回、2000 WJ / 500 个上限、JTI 资格 |
| P5-6 | 事件查询/订阅、补 5 个缺失合约（17 个）、自定义 ABI 交互 `/tools/custom` |
| P5-7 | 合约源码展示 + solc Web Worker 编译比对、部署清单 21 条 |

### 12-15：对等收尾（PR #118 / #119）

- 清单翻转：13/13 + 4/4 全 full → `check:parity` 报「🔵 切换就绪」
- 补 3 处「v1 有 v2 没有」：地址页 DID 身份条、地址页合约源码区、合约工具操作记录
- 修 `/jns` 大小写特例（`GM.j` / `Nana.j` 查不到 + 小写孪生域名串号）
- 修 `check:parity` 门禁盲区（stale-missing 只扫 routes 不扫 staticTools）
- 移植完成总结文档 `docs/v1-parity-complete-20261215.md`
- 首次纠正部署认知：**线上一直停在三周前的产物**（11-25 之后 75 个 commit 未上线）→ 已重部署

### 12-16：结项日（PR #120 / #121）

| PR | 内容 |
|---|---|
| #120 | `check:parity` / `check:surface` **接进 PR CI**（此前只在文档里写「判定方式」，CI 从未跑过）+ 5 条门禁接线测试 + 3 份文档现状对齐 + P5-2~P5-7 状态 ⏳→✅ |
| #121 | **双跑逐页对照**（P5-8 第 3 条判据）+ 修 3 个真 bug + 12 条新测试 |

**#121 修的 3 个真 bug**（都是「数据对、码对，只有顺序/默认值错」，脚本门禁发现不了）：

| # | 现象 | 根因 |
|---|---|---|
| 1 | `/core/checkin` 默认显示 **2026-11**、只加载 60/1087 条就停、还显示「数据完整」 | `monthKeysArr` 是降序数组，取默认月写成 `[length-1]`（最旧）；`shouldContinue()` 停掉自动加载 |
| 2 | `/jnsvote` 首屏是 **#1**（最早），v1 是 **#8 → #7** | v2 一次 multicall 拿 1..N 后按升序 push；v1 是边读边插的倒序 |
| 3 | 红包页**没有**「刚刚创建过的红包（本地缓存）」 | v1 用 localStorage 记（合约无事件）；v2 完全没做 → 新增 `utils/redpacket-history.ts` + 列表 |

---

## 三、关键数字（2026-12-16 实测）

```
npm run build            EXIT 0
npx vitest run           1411 passed (87 files)
node --test tests/jvaddress.test.ts   3 passed   → 合计 1414
npm run check:baseline   ✅ 测试基线与实测一致
npm run check:parity     ✅ 13/13 + 4/4 full → 🔵 切换就绪
npm run check:surface    ✅ 27 / 26 / 6 / 11 / 17
npm run check:roadmap    ✅ 26 视图 39 模块 0 漏项
```

**线上**：`https://jscan2.f7t.cn`，dist/index.html md5 `8fda9978e33bc6818a5efa087ff0bce7`
（本地 = 远端；`/`、`/cryptojunks`、`/tools/contract/wj` 均 200）
**产物**：assets 65 个（11-25 时只有 38 个 —— 差的就是「三周没部署」）
**GitHub Pages 自动部署**：每次 push 到 `explorer-v2` 会跑 `Deploy to GitHub Pages`（success），
**但那是 fork 的 Pages，不是我们线上**；线上只有 `deploy-explorer-v2.sh` 会动。

---

## 四、踩过的坑与萃取的原则（本项目最重要的遗产）

1. **「门禁绿」≠「清单对」** —— 清单 `lastVerified` 停在旧 commit 时，未打勾项必须重读代码复核，不能照抄旧 gaps
2. **「判据写了」≠「判据在跑」** —— 文档里写「判定方式：npm run X」，下一步必须问「CI 真的跑 X 吗」（第三次同型盲区）
3. **PR 状态（`merged:false`）不能作为「代码是否在主线」的判据** —— 合并栈 PR 合入后原 PR 不自动标 merged，一律查主线代码
4. **「能力在别处」不算对等** —— 对等判据看的是「v1 用户能看到那个视图的位置」（ContractSourceVerify 在 `/contracts` 不在地址页 = 缺口）
5. **部署判定必须「先 build 再比 md5」** —— 顺序反了会拿任意历史产物比线上，白跑一轮还报「无需部署」
6. **改门禁/改基线必须同批改数字** —— CI 红很多时候不是 flaky，是文档数字落后
7. **对等不是「v1 有 → v2 补」** —— v1 有但做错了，v2 用对的做法或干脆不做（首页能量聚合卡被否两次）
8. **拿落后当标准比不做更糟** —— 11-18 定调：呈现层 v2 更优的不回退（wei 那 20 位数字、页脚数字页号）
9. **「自动化做不了」要先验证到根因** —— Playwright 在 macOS 11 起不来，只是自带 chromium 缺符号，`channel:'chrome'` 就行
10. **两份清单必须交叉核对** —— 路线图 §一 全 ✅ / §二 P5 全 ⏳ 并存了一个月没人发现

---

## 五、遗留与后续

### 唯一阻塞：正式域名切换（需教链决策）

| 项 | 现状 |
|---|---|
| `jscan.jnsdao.com` A 记录 | `101.32.253.192`（**不是我们这台**，SSH 公钥不通） |
| `jnsdao.com` NS | ns1/ns2/ns3.dnsowl.com（**无 API 凭据**） |
| 方案 | `docs/switchover-plan.md` 三阶段（预置证书 → 改 DNS → 302 深链兼容），nginx 片段 12-05 实跑过 |

需要教链定：**谁有权改 101.32.253.192 / 谁有 dnsowl 的管理权限**。
或者由持有机配合把 `jscan.jnsdao.com` 的 server 块与证书部署到那台机器。

### 明确不做（已决策）

- 首页「Free/Reserved 能量合计」聚合卡（11-19 教链定调，v1 语义站不住）
- 迁移到新云主机（12-15 教链：「暂时先不迁移了」）
- v1 的 `:8503` / `:8505` 带端口 RPC 端点（10-29 已统一废弃）
- SEO / SSR、Angular 1.x 技术栈复刻

### 可选后续

- `check:roadmap` 不校验 §二 P5 表状态（两份清单交叉核对的自动化，可加门禁）
- 清单 `lastVerified.v2Commit` 落后主线时给警告（11-19 记过，未做）

---

*生成：2026-12-16 by 大白（💎）*
*依据：`check:parity` / `check:surface` / `check:roadmap` / `check:baseline` / `npm test` 实测 + 线上双跑对照*

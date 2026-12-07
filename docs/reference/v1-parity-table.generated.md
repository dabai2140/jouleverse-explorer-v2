<!-- 由 scripts/v1-parity-check.mjs --markdown 生成，请勿手改 -->

| v1 路由 | v2 对应 | 对等状态 |
|---|---|---|
| `/` | `/` | 🟡 部分（2 项缺口） |
| `/block/:blockId` | `/block/:number` | 🟡 部分（1 项缺口） |
| `/tx/:transactionId` | `/tx/:hash` | ✅ 对等 |
| `/address/:addressId` | `/address/:address` | 🟡 部分（5 项缺口） |
| `/did/:jnsId` | `/did/:jnsId` | ✅ 对等 |
| `/cryptojunks` | `/cryptojunks` | ✅ 对等 |
| `/cryptojunks/page/:pageId` | `/cryptojunks/page/:pageId` | ✅ 对等 |
| `/cryptojunks/page/:pageId/id/:junkId` | `/cryptojunks/page/:pageId/id/:junkId` | ✅ 对等 |
| `/redpacket` | `/redpacket` | ✅ 对等 |
| `/redpacket/:redpacketId` | `/redpacket/:packetId` | ✅ 对等 |
| `/jns/:jnsId` | `/jns/:name` | 🟡 部分（3 项缺口） |
| `/jnsvote` | `/jnsvote` / `/jnsvote/:id` | ✅ 对等 |
| `/core/checkin` | `/core/checkin` | ✅ 对等 |

| v1 工具页 | v2 对应 | 对等状态 |
|---|---|---|
| `/tools/index.html` | `/tools` | 🟡 部分（1 项缺口） |
| `/tools/core/index.html` | `/tools/contract/:key` | 🟡 部分（2 项缺口） |
| `/tools/contractx/index.html` | ❌ 无 | ❌ 缺失（1 项缺口） |
| `/tools/airdrop/merkle-proof-generator.html` | `/tools/merkle` | ✅ 对等 |

**合计**：13 条 v1 路由（full 9 / partial 4 / missing 0）；工具页 4 个（full 1 / partial 2 / missing 1）。
**尚未切换就绪**：还有 7 项未打勾。

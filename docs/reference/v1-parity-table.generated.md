<!-- 由 scripts/v1-parity-check.mjs --markdown 生成，请勿手改 -->

| v1 路由 | v2 对应 | 对等状态 |
|---|---|---|
| `/` | `/` | ✅ 对等 |
| `/block/:blockId` | `/block/:number` | ✅ 对等 |
| `/tx/:transactionId` | `/tx/:hash` | ✅ 对等 |
| `/address/:addressId` | `/address/:address` | ✅ 对等 |
| `/did/:jnsId` | `/did/:jnsId` | ✅ 对等 |
| `/cryptojunks` | `/cryptojunks` | ✅ 对等 |
| `/cryptojunks/page/:pageId` | `/cryptojunks/page/:pageId` | ✅ 对等 |
| `/cryptojunks/page/:pageId/id/:junkId` | `/cryptojunks/page/:pageId/id/:junkId` | ✅ 对等 |
| `/redpacket` | `/redpacket` | ✅ 对等 |
| `/redpacket/:redpacketId` | `/redpacket/:packetId` | ✅ 对等 |
| `/jns/:jnsId` | `/jns/:name` | ✅ 对等 |
| `/jnsvote` | `/jnsvote` / `/jnsvote/:id` | ✅ 对等 |
| `/core/checkin` | `/core/checkin` | ✅ 对等 |

| v1 工具页 | v2 对应 | 对等状态 |
|---|---|---|
| `/tools/index.html` | `/tools` | ✅ 对等 |
| `/tools/core/index.html` | `/tools/contract/:key` | ✅ 对等 |
| `/tools/contractx/index.html` | `/tools/custom` | ✅ 对等 |
| `/tools/airdrop/merkle-proof-generator.html` | `/tools/merkle` | ✅ 对等 |

**合计**：13 条 v1 路由（full 13 / partial 0 / missing 0）；工具页 4 个（full 4 / partial 0 / missing 0）。
**切换就绪**：全部对等项已打勾，v1 可安全 302。

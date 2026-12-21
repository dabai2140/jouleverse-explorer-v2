#!/usr/bin/env node
// scripts/smoke-jnsdaov-npub.mjs
// ─────────────────────────────────────────────────────────────
// JNSDAO V 的 npub 读写链路冒烟（手动触发 · 只读 · RPC 零负担）
//
// 用途：验证地址页「登记 npub 公钥」那条链路的读侧与编码侧都是对的。
//   1. `query(addr)` 能读到徽章，元数据里的 `hex` 恰好 32 字节；
//   2. 该 hex 编成 npub，再解回 hex —— 与链上返回值逐字节一致（往返无损）；
//   3. `register(bytes32)` 的 selector 与 ABI 编码一致（4 字节 + 32 字节定长）；
//   4. 不合法输入被拒（nsec / 截断 / 裸 hex）—— 绝不能被「补零」蒙过去。
//
// 为什么需要它：register 是写操作，冒烟脚本**不能**广播交易（钱和权限都是真的）。
// 所以这里只验「读得到 + 编得对 + 拒得掉」三件；真正的写链路留给人工在真机上点一次。
//
// 用法：
//   node scripts/smoke-jnsdaov-npub.mjs
//   SMOKE_RPC=https://... node scripts/smoke-jnsdaov-npub.mjs
//
// 退出码：0 = 全部通过；1 = 有失败项
// ─────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createPublicClient, http, encodeFunctionData, toFunctionSelector } from 'viem'
import { hexToNpub, npubToHex } from '../src/utils/npub.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

function readSrc(rel) { return readFileSync(join(ROOT, rel), 'utf8') }
function extract(src, re, label, filename) {
  const m = src.match(re)
  if (!m || !m[1]) {
    console.error(`❌ 无法从 ${filename} 抽取 ${label}：正则失配，源码格式可能已变化。`)
    process.exit(1)
  }
  return m[1]
}

const chainSrc = readSrc('src/config/chain.ts')
const jnsdaovSrc = readSrc('src/contracts/jnsdaov.ts')

const CHAIN_ID = Number(extract(chainSrc, /id:\s*(\d+)/, 'chainId', 'src/config/chain.ts'))
const HTTP_RPC = process.env.SMOKE_RPC || extract(chainSrc, /http:\s*\['([^']+)'\]/, 'RPC http 端点', 'src/config/chain.ts')
const MULTICALL3 = extract(chainSrc, /multicall3:\s*\{\s*address:\s*'([^']+)'/, 'multicall3 地址', 'src/config/chain.ts')
const V_ADDRESS = extract(jnsdaovSrc, /JNSDAO_V_ADDRESS\s*=\s*'([^']+)'/, 'JNSDAO_V_ADDRESS', 'src/contracts/jnsdaov.ts')

const chain = {
  id: CHAIN_ID,
  name: 'Jouleverse',
  nativeCurrency: { name: 'J', symbol: 'J', decimals: 18 },
  rpcUrls: { default: { http: [HTTP_RPC] } },
  contracts: { multicall3: { address: MULTICALL3 } },
}

const abi = [
  { inputs: [{ internalType: 'uint256', name: 'index', type: 'uint256' }], name: 'tokenByIndex',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }], stateMutability: 'view', type: 'function' },
  { inputs: [{ internalType: 'uint256', name: 'tokenId', type: 'uint256' }], name: 'ownerOf',
    outputs: [{ internalType: 'address', name: '', type: 'address' }], stateMutability: 'view', type: 'function' },
  { inputs: [{ internalType: 'address', name: 'addr', type: 'address' }], name: 'query',
    outputs: [{ internalType: 'string', name: '', type: 'string' }], stateMutability: 'view', type: 'function' },
  { inputs: [{ internalType: 'bytes32', name: 'hexkey', type: 'bytes32' }], name: 'register',
    outputs: [], stateMutability: 'nonpayable', type: 'function' },
]

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`)
}

console.log('── JNSDAO V npub smoke ──')
console.log(`chain=${CHAIN_ID} rpc=${HTTP_RPC}`)
console.log(`contract=${V_ADDRESS} multicall3=${MULTICALL3}\n`)

const client = createPublicClient({ chain, transport: http(HTTP_RPC) })

try {
  // ── Phase 1：ABI 侧（不需要网络）──
  console.log('Phase 1 · register 编码')
  const sel = toFunctionSelector('register(bytes32)')
  const data = encodeFunctionData({ abi, functionName: 'register', args: ['0x' + '11'.repeat(32)] })
  check('register(bytes32) selector 与 ABI.encodeFunctionData 一致', data.slice(0, 10) === sel, sel)
  check('calldata 定长 4+32 字节（74 个 hex 字符）', data.length === 74, `${data.length}`)

  // ── Phase 2：抽样读链上徽章 ──
  console.log('\nPhase 2 · 抽样读徽章并往返解码')
  const owners = []
  for (const idx of [0n, 1n, 2n]) {
    try {
      const tid = await client.readContract({ address: V_ADDRESS, abi, functionName: 'tokenByIndex', args: [idx] })
      const owner = await client.readContract({ address: V_ADDRESS, abi, functionName: 'ownerOf', args: [tid] })
      owners.push({ idx, tid, owner })
    } catch { /* 索引越界：token 数量不足 3 个，跳过（不是失败） */ }
  }
  check('至少能抽到 1 个 JNSDAO V 持有者', owners.length >= 1, `${owners.length} 个样本`)

  let roundtripOk = 0
  let hexLenOk = 0
  for (const o of owners) {
    const uri = await client.readContract({ address: V_ADDRESS, abi, functionName: 'query', args: [o.owner] })
    const s = String(uri)
    if (!s.startsWith('data:application/json;base64,')) {
      console.log(`   ⚠️ #${o.idx} 元数据不是内联 base64 JSON，跳过`)
      continue
    }
    const meta = JSON.parse(Buffer.from(s.split(',')[1], 'base64').toString('utf8'))
    const hex = String(meta.hex ?? '')
    if (hex.length === 64) hexLenOk++
    const npub = hexToNpub(hex)
    const back = npub ? npubToHex(npub) : null
    const ok = !!back && back.toLowerCase() === ('0x' + hex).toLowerCase()
    if (ok) roundtripOk++
    console.log(`   #${o.idx} owner=${o.owner} npub=${npub ?? '(不可解码)'} roundtrip=${ok}`)
  }
  check('抽样徽章的 hex 均为 32 字节', owners.length > 0 && hexLenOk === owners.length, `${hexLenOk}/${owners.length}`)
  check('hex→npub→hex 往返无损', owners.length > 0 && roundtripOk === owners.length, `${roundtripOk}/${owners.length}`)

  // ── Phase 3：不合法输入必须被拒（反证，不依赖网络）──
  console.log('\nPhase 3 · 非法输入必须被拒')
  const sampleHex = '6fdc0877997369a6e6c39f0d739b96623c14673f70625076e75c28651d7b4f82'
  const sampleNpub = hexToNpub(sampleHex)
  check('nsec 前缀（私钥）被拒', npubToHex(sampleNpub.replace(/^npub/, 'nsec')) === null)
  check('截断 npub 被拒（不许解出「部分字节」）', npubToHex(sampleNpub.slice(0, 30)) === null)
  check('裸 hex 被拒（不是 npub 形状）', npubToHex(sampleHex) === null)
  check('空串被拒', npubToHex('') === null)
} catch (e) {
  console.error('\n💥 冒烟脚本异常：', e?.shortMessage || e?.message || e)
  process.exit(1)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n── 结果：${results.length - failed.length}/${results.length} 通过 ──`)
if (failed.length) {
  for (const f of failed) console.error(`❌ ${f.name}`)
  process.exit(1)
}

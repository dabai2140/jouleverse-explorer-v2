// @vitest-environment node
// 写前链校验的**接线**门禁（2026-12-23）。
//
// 守的形态与 tests/address-label-wiring.spec.ts 同类：util 写好了 ≠ 视图在用。
// 第一批补的是三处**完全没校验**的写入点（ContractTool / CustomAbi.sendWrite /
// CoreAssetsPanel 的 npub 登记）＋ 五处 `catch {}` 吞掉切链失败的（JNSQuery ×3 /
// JnsMintPanel / JnsEndorse）。
// 第二批（2026-12-23 同日）把剩下 7 处旧写法（composable / 视图里仍是裸 switchChain）
// 一并收编到 ensureJouleverseChain，本文件同时守两批，防日后回退。
//
// 判据：每个写入点源码里必须出现
//   ① `ensureJouleverseChain(` 调用
//   ② 它在 `writeContract(` **之前**（按字符位置判定，不是「文件里有就行」）
//   ③ 守卫失败要 return（不落到 writeContract）——用 !guard.ok 分支断言
// 另加一条反向自证：伪造一段「校验写在 writeContract 之后」的源码，判据必须判否。
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** 返回 { guardAt, writeAt }；缺任一为 -1 */
function guardOrder(src: string): { guardAt: number; writeAt: number } {
  return {
    guardAt: src.indexOf('ensureJouleverseChain('),
    writeAt: src.indexOf('writeContract('),
  }
}

/** 「已经校验过」的判定：守卫调用在写入之前，且有 !guard.ok + return 的早退 */
function guarded(src: string): boolean {
  const { guardAt, writeAt } = guardOrder(src)
  if (guardAt < 0 || writeAt < 0 || guardAt > writeAt) return false
  return /if\s*\(!guard\.ok\)/.test(src) && /return/.test(src.slice(src.indexOf('if (!guard.ok)'), writeAt))
}

describe('写前链校验接线 — 三处裸写入点必须在 writeContract 之前校验', () => {
  it('ContractTool（合约交互工具）写分支先校验链', () => {
    expect(guarded(read('src/components/ContractTool.vue'))).toBe(true)
  })

  it('CustomAbi.sendWrite 先校验链', () => {
    expect(guarded(read('src/views/CustomAbi.vue'))).toBe(true)
  })

  it('CoreAssetsPanel 的 npub 登记先校验链', () => {
    expect(guarded(read('src/components/CoreAssetsPanel.vue'))).toBe(true)
  })

  it('JNSQuery 的 bind/unbind/转移 三处都先校验链（原先 catch {} 吞掉切链失败）', () => {
    const src = read('src/views/JNSQuery.vue')
    // 三个写入点各自都要有一次守卫调用
    expect((src.match(/ensureJouleverseChain\(/g) ?? []).length).toBe(3)
    expect(guarded(src)).toBe(true)
  })

  it('JnsMintPanel / JnsEndorse 都先校验链', () => {
    for (const f of ['src/components/JnsMintPanel.vue', 'src/components/JnsEndorse.vue']) {
      expect(guarded(read(f)), f).toBe(true)
    }
  })

  it('守卫失败时走 chainGuardMessage（不要把「取消」与「失败」说成同一句）', () => {
    for (const f of [
      'src/components/ContractTool.vue',
      'src/views/CustomAbi.vue',
      'src/components/CoreAssetsPanel.vue',
    ]) {
      expect(read(f), f).toContain('chainGuardMessage(')
    }
  })
})

describe('判据自证：校验写在写入之后必须判否（否则门禁恒绿）', () => {
  it('guard 在 writeContract 之后 → false', () => {
    const fake = `
      async function go() {
        const hash = await writeContract(config, {})
        const guard = await ensureJouleverseChain(config)
        if (!guard.ok) return
      }
    `
    expect(guarded(fake)).toBe(false)
  })

  it('有 guard 调用但失败不 return → false', () => {
    const fake = `
      async function go() {
        const guard = await ensureJouleverseChain(config)
        if (!guard.ok) { console.log('bad') }
        const hash = await writeContract(config, {})
      }
    `
    expect(guarded(fake)).toBe(false)
  })

  it('正样本 → true', () => {
    const fake = `
      async function go() {
        const guard = await ensureJouleverseChain(config)
        if (!guard.ok) { msg.value = chainGuardMessage(guard); return }
        const hash = await writeContract(config, {})
      }
    `
    expect(guarded(fake)).toBe(true)
  })
})

// ── 第二批：剩下 7 处旧写法收编（2026-12-23）──────────────────────────────
//
// 这 7 处此前是 `await switchChain(…, { chainId })` 裸调用（失败会 throw/return，
// 不会错链发交易，但缺「回读确认」这层保险，且文案是手写的一句）。
// 收编后判据同上：`ensureJouleverseChain(` 在 `writeContract(` 之前，失败分支有 throw/return。
//
// 注意这 7 处**不是**「有 guard 就 return」的视图形态：composable 里是 `!guard.ok → throw`，
// 所以判据用 throw 或者 return 任一并存即可（见 guardedViaThrowOrReturn）。
function guardedStrict(src: string): boolean {
  const writeAt = src.indexOf('writeContract(')
  if (writeAt < 0) return false
  // 形态 A：直接调 ensureJouleverseChain（guard 变量 + !guard.ok 分支 throw/return）
  const guardAt = src.indexOf('ensureJouleverseChain(')
  if (guardAt >= 0 && guardAt < writeAt) {
    const branch = src.slice(guardAt, writeAt)
    if (/!guard\.ok/.test(branch) && /(throw|return)/.test(branch)) return true
  }
  // 形态 B：走本文件内的 ensureChain() 包装（useJNSVoteGovernance / useRedPacket）
  //         —— 包装体内必须是 ensureJouleverseChain + !guard.ok throw，
  //         且写调用前（前 800 字符窗口）确实调用了包装。
  const helper = /async function ensureChain\(\)[\s\S]*?\n  \}/.exec(src)?.[0]
    ?? /const ensureChain = async \(\)[\s\S]*?\n  \}/.exec(src)?.[0]
  if (!helper || !helper.includes('ensureJouleverseChain(') || !/!guard\.ok/.test(helper) || !/throw/.test(helper)) return false
  return src.slice(Math.max(0, writeAt - 800), writeAt).includes('ensureChain()')
}

describe('写前链校验接线 — 第二批 7 处旧写法已收编（不再有裸 switchChain）', () => {
  const files = [
    'src/composables/useJNSVote.ts',
    'src/composables/useJNSVoteGovernance.ts',
    'src/composables/useMultisig.ts',
    'src/composables/useRedPacket.ts',
    'src/views/AddressDetail.vue',
    'src/views/CoreIdCheckIn.vue',
    'src/views/WJOperations.vue',
  ]

  for (const f of files) {
    it(`${f} 先校验链再写，且不再裸调 switchChain`, () => {
      const src = read(f)
      expect(guardedStrict(src), f).toBe(true)
      // 非注释行里不得再出现裸 switchChain（注释里提「原来 switchChain」是记录，允许）
      const bare = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
      expect(bare).not.toContain('switchChain(')
    })
  }

  it('UseJNSVote 的 SwitchChainError 携带 guard 文案（不再固定一句手写提示）', () => {
    const src = read('src/composables/useJNSVote.ts')
    expect(src).toContain('chainGuardMessage(guard)')
    // 视图侧原先硬编码的那句应随之消失（文案统一由 chainGuardMessage 给）
    for (const v of ['src/views/JNSVote.vue', 'src/views/JNSVoteProposalDetail.vue']) {
      expect(read(v), v).not.toContain('手动切换到 Jouleverse 网络（Chain ID: 3666')
    }
  })

  it('判据自证：guard 在 write 之后 / 失败分支什么都不做 → 必判否', () => {
    expect(guardedStrict(`
      async function go() {
        const hash = await writeContract(c, {})
        const guard = await ensureJouleverseChain(c)
        if (!guard.ok) throw new Error('x')
      }
    `)).toBe(false)
    expect(guardedStrict(`
      async function go() {
        const guard = await ensureJouleverseChain(c)
        if (!guard.ok) { console.log('nope') }
        const hash = await writeContract(c, {})
      }
    `)).toBe(false)
    // 形态 B 反向：包装器吞掉 guard（不 throw）→ 必判否
    expect(guardedStrict(`
      async function ensureChain() {
        const guard = await ensureJouleverseChain(w)
        if (!guard.ok) console.log('swallow')
      }
      async function go() {
        await ensureChain()
        const hash = await writeContract(w, {})
      }
    `)).toBe(false)
  })
})


// ── 写操作的 from 必须钉死（2026-12-23 第二轮）──────────────────────────────
//
// 2026-11-27 的真实 4100 故障：写操作的 from 不传时取 wagmi state 里的账户，
// 与界面校验/展示的地址可能分叉 → 钱包判「未授权」且不弹签名框。
// 收口方式不是逐点传，而是**每个 writeContract 调用对象里都必须显式出现 account**：
// 漏一个就等于留一个 4100 入口，而且不会报错（文案是英文原始错误）。
//
// 判据：扫 src/** 全部 writeContract(...) 调用的对象字面量文本，必须含 `account`；
// 反向自证：伪造一个不带 account 的调用，判据必须判否。
import { readdirSync, statSync } from 'node:fs'

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.(ts|vue)$/.test(name)) out.push(p)
  }
  return out
}

/** 返回所有 writeContract(...) 调用点：{ file, line, hasAccount } */
function writeCallSites(root: string): { file: string; line: number; hasAccount: boolean }[] {
  const sites: { file: string; line: number; hasAccount: boolean }[] = []
  for (const abs of walk(join(root, 'src'))) {
    const src = readFileSync(abs, 'utf8')
    const re = /writeContract\(([^)]*?)\{/g
    let m: RegExpExecArray | null
    while ((m = re.exec(src))) {
      const start = m.index
      let i = m.index + m[0].length
      let depth = 1
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++
        else if (src[i] === '}') depth--
        i++
      }
      const body = src.slice(m.index + m[0].length, i)
      sites.push({
        file: abs.slice(root.length + 1),
        line: src.slice(0, start).split('\n').length,
        hasAccount: /\baccount\b/.test(body),
      })
    }
  }
  return sites
}

describe('写操作 from 必须钉死：每个 writeContract 调用都显式带 account（4100 防线）', () => {
  const root = resolve(__dirname, '..')
  const sites = writeCallSites(root)

  it('扫到的调用点数量与预期一致（22 个；数量变了说明有新增/删除，需要重新确认是否带 account）', () => {
    expect(sites.length).toBe(22)
  })

  it('全部 22 个调用点都带 account（不允许「漏一个」）', () => {
    const bad = sites.filter(s => !s.hasAccount).map(s => `${s.file}:${s.line}`)
    expect(bad, `以下调用点没有带 account：${bad.join(', ')}`).toEqual([])
  })

  it('判据自证：伪造一个不带 account 的调用 → 必被端出来', () => {
    const fake = `
      const hash = await writeContract(config, {
        address: X,
        abi: ABI,
        functionName: 'transfer',
        args: [to, amount],
      })
    `
    const re = /writeContract\(([^)]*?)\{/
    const m = re.exec(fake)!
    let i = m.index + m[0].length
    let depth = 1
    while (i < fake.length && depth > 0) {
      if (fake[i] === '{') depth++
      else if (fake[i] === '}') depth--
      i++
    }
    expect(/\baccount\b/.test(fake.slice(m.index + m[0].length, i))).toBe(false)
  })
})

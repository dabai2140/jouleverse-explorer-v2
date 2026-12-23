// @vitest-environment node
// 写前链校验的**接线**门禁（2026-12-23）。
//
// 守的形态与 tests/address-label-wiring.spec.ts 同类：util 写好了 ≠ 视图在用。
// 本轮补的 utils/chain-guard.ts 若只是躺在那里，三处不做校验的写入点
// （ContractTool / CustomAbi.sendWrite / CoreAssetsPanel 的 npub 登记）
// 仍会在钱包停在别的链时把交易签错链。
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

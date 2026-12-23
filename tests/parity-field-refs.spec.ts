// @vitest-environment node
// §2.3 字段级清单「引用即校验」门禁（2026-12-23）
//
// 为什么要它：§2.1 路由表自 2026-12-18 起有 `checkChecklistTable` 逐行守状态，
// 而 §2.3 字段级清单是**散文表、没有任何门禁** → 12-09 与 12-21 各腐烂 15 行 / 7 行
// （写「❌ 未实现」，代码半月前就合入了），两次都是人工逐页复核才纠回来。
//
// 本门禁只做机器能判的那一半：**§2.3 用反引号点名的仓内文件必须真实存在**。
// 「写的结论对不对」机器判不了，留给复核注；但「文件在不在」能离线判、且
// 文件名漂移 / 删文件不改文档正是腐烂的第一形态。
//
// 豁免必须是写清理由的显式清单（FIELD_REF_ALLOW），且**过期也报错**（豁免条目
// 现在若存在了 → 说明豁免该删）。反向：伪造一个不存在的引用 → 判否。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FIELD_REF_ALLOW,
  checkFieldRefs,
  extractFieldSection,
  fieldFileRefs,
} from '../scripts/v1-parity-check.mjs'

const ROOT = resolve(__dirname, '..')
const readChecklist = () => readFileSync(resolve(ROOT, 'docs/v1-parity-checklist.md'), 'utf8')

describe('§2.3 字段级清单 — 真实清单引用全部可解析', () => {
  it('真实清单：有引用被解析出来，且文件全部存在（豁免项单列）', () => {
    const { errors, refs } = checkFieldRefs(readChecklist(), ROOT)
    expect(refs).toBeGreaterThan(15)
    expect(errors).toEqual([])
  })

  it('§2.3 小节能被正确定位（不以无节状态假绿）', () => {
    const section = extractFieldSection(readChecklist())
    expect(section).toBeTruthy()
    expect(section).not.toContain('## 二·五')
  })

  it('抄自 §2.3 的真实引用里能认出 .vue / .ts（不是把任意反引号都当文件）', () => {
    const refs = fieldFileRefs(readChecklist()) ?? []
    expect(refs).toContain('src/utils/abi-decode.ts')
    expect(refs).toContain('AddressDetail.vue')
    // 非文件的反引号（函数名 / 字段名）不该被当成文件引用
    expect(refs).not.toContain('validateMintName')
    expect(refs).not.toContain('released/used/available')
    expect(refs).not.toContain('npubToHex')
  })
})

describe('判据自证：伪造坏引用 / 过期的豁免必须被端出来', () => {
  const markdown = (body: string) => `### 2.3 字段级\n\n| 行 | v2 现状 |\n|---|---|\n${body}\n\n## 二·五 下节\n`

  it('引用一个不存在的文件 → 报错', () => {
    const r = checkFieldRefs(markdown('| a | ✅ `src/utils/ghost-file.ts` |'), '/nonexistent-root', {
      exists: () => false,
    })
    expect(r.errors.some(e => e.includes('ghost-file.ts'))).toBe(true)
  })

  it('豁免清单里的文件若「现在存在」→ 豁免过期也报错（豁免不能永久免死）', () => {
    const target = [...FIELD_REF_ALLOW.keys()][0]
    const r = checkFieldRefs(markdown(`| a | ✅ \`${target}\` |`), '/x', { exists: () => true })
    expect(r.errors.some(e => e.includes('豁免清单已过期'))).toBe(true)
  })

  it('豁免项不存在 → 放行（v1 源文件 / 已作废条目）', () => {
    const target = [...FIELD_REF_ALLOW.keys()][0]
    const r = checkFieldRefs(markdown(`| a | ✅ \`${target}\` |`), '/x', { exists: () => false })
    expect(r.errors).toEqual([])
  })

  it('找不到 ### 2.3 → 报错，而不是空表通过', () => {
    const r = checkFieldRefs('# 没有这一节\n\n### 2.1 x\n', '/x', { exists: () => false })
    expect(r.errors.length).toBeGreaterThan(0)
  })

  it('§2.3 存在但没有任何文件引用 → 报错（解析器失效不许假绿）', () => {
    const r = checkFieldRefs(markdown('| a | ✅ 全部做了 |'), '/x', { exists: () => false })
    expect(r.errors.length).toBeGreaterThan(0)
  })
})

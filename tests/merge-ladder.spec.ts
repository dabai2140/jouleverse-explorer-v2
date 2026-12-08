import { describe, expect, it } from 'vitest'

import {
  judgeStep,
  parseBranchArgs,
  prNumberOf,
  summarizeLadder,
} from '../scripts/merge-ladder.mjs'

/**
 * 这些用例守的是「阶梯结论怎么算」——也就是脚本唯一需要判断力的部分。
 * 判定错了不会报错，只会安静地给出一个错的结论：
 * 「12 个都绿」和「1 个真断」的区别，决定了下一个人要不要花一天去查。
 */

const gate = (id, ok, docSensitive = false) => ({ id, ok, docSensitive })

describe('parseBranchArgs', () => {
  it('取出 --branches 后的分支名', () => {
    expect(parseBranchArgs(['--fast', '--branches', 'a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  })

  it('遇到下一个 --flag 就停（否则 --json 会被当成分支名）', () => {
    expect(parseBranchArgs(['--branches', 'a', 'b', '--json'])).toEqual(['a', 'b'])
  })

  it('没有 --branches 时返回空数组，交给调用方回退到 API', () => {
    expect(parseBranchArgs(['--fast'])).toEqual([])
  })
})

describe('prNumberOf', () => {
  it('从 `#106 feat/1129-daily` 抽号码', () => {
    expect(prNumberOf('#106 feat/1129-daily')).toBe(106)
  })

  it('纯数字也算', () => {
    expect(prNumberOf('113')).toBe(113)
  })

  it('抽不到时返回 Infinity（排序时沉底，不会被当成第 1 位）', () => {
    expect(prNumberOf('feat/some-branch')).toBe(Infinity)
  })
})

describe('judgeStep — 绿', () => {
  it('全部门禁通过 → green', () => {
    const r = judgeStep({ mergeStatus: 'OK', gates: [gate('build', true), gate('vitest', true)] })
    expect(r.verdict).toBe('green')
  })
})

describe('judgeStep — 合不进去', () => {
  it('代码冲突 → blocked，且不把「合不进去」误报成「合进去坏了」', () => {
    const r = judgeStep({ mergeStatus: 'CONFLICT', gates: [] })
    expect(r.verdict).toBe('blocked')
  })

  it('分支不存在 → blocked', () => {
    expect(judgeStep({ mergeStatus: 'MISSING', gates: [] }).verdict).toBe('blocked')
  })
})

describe('judgeStep — 真断点', () => {
  it('build 红（非 docs 门禁）→ broken', () => {
    const r = judgeStep({ mergeStatus: 'OK', gates: [gate('build', false)] })
    expect(r.verdict).toBe('broken')
    expect(r.reasons).toContain('build')
  })

  it('★ 无文档冲突的一级上，roadmap 红就是真断——不能因为是 docs 门禁就放过', () => {
    // 这一条是反向验证的重点：如果实现写成「docSensitive 一律不算断」，
    // 那么一个真的把路线图改坏、但没发生文档冲突的 PR 会被判绿。
    const r = judgeStep({ mergeStatus: 'OK', gates: [gate('roadmap', false, true)] })
    expect(r.verdict).toBe('broken')
  })

  it('surface 红（结构回退，非 docs 门禁）在 DOCS_RESOLVED 级上仍是真断', () => {
    const r = judgeStep({ mergeStatus: 'DOCS_RESOLVED', gates: [gate('surface', false, false)] })
    expect(r.verdict).toBe('broken')
  })
})

describe('judgeStep — 文档失真（不是代码坏了）', () => {
  it('DOCS_RESOLVED 级上 roadmap/parity 红 → doc-artifact，不是 broken', () => {
    const r = judgeStep({
      mergeStatus: 'DOCS_RESOLVED',
      gates: [gate('roadmap', false, true), gate('parity', false, true), gate('surface', true)],
    })
    expect(r.verdict).toBe('doc-artifact')
  })

  it('DOCS_RESOLVED 级上 build 红 → 仍是 broken（文档冲突不豁免代码门禁）', () => {
    const r = judgeStep({
      mergeStatus: 'DOCS_RESOLVED',
      gates: [gate('roadmap', false, true), gate('build', false, false)],
    })
    expect(r.verdict).toBe('broken')
    expect(r.reasons).toEqual(['build'])
  })
})

describe('summarizeLadder', () => {
  const step = (verdict, label) => ({ label, mergeStatus: 'OK', gates: [], judgement: { verdict, reasons: [] } })

  it('分别计数四种结论', () => {
    const s = summarizeLadder([
      step('green', 'a'),
      step('doc-artifact', 'b'),
      step('broken', 'c'),
      step('blocked', 'd'),
    ])
    expect(s).toMatchObject({ total: 4, green: 1, docArtifact: 1, broken: 1, blocked: 1 })
  })

  it('firstBroken 取阶梯上第一个，不是最后一个（要先修的才是它）', () => {
    const s = summarizeLadder([step('green', 'a'), step('broken', 'b'), step('broken', 'c')])
    expect(s.firstBroken).toBe('b')
  })

  it('全绿时 firstBroken / firstBlocked 为 null', () => {
    const s = summarizeLadder([step('green', 'a')])
    expect(s.firstBroken).toBeNull()
    expect(s.firstBlocked).toBeNull()
  })
})

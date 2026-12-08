import { existsSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import type { LadderStep, StepVerdict } from '../scripts/merge-ladder.mjs'
import {
  DOC_SPECS,
  GATES,
  judgeStep,
  parseBranchArgs,
  prNumberOf,
  summarizeLadder,
  toGateResult,
} from '../scripts/merge-ladder.mjs'

/**
 * 这些用例守的是「阶梯结论怎么算」——也就是脚本唯一需要判断力的部分。
 * 判定错了不会报错，只会安静地给出一个错的结论：
 * 「12 个都绿」和「1 个真断」的区别，决定了下一个人要不要花一天去查。
 */

// 走 toGateResult 构造，而不是手写对象字面量：
// 手写会漏字段（TS2739），而且 12-08 那次「漏抄 ackSensitive」正是手写返回对象造成的。
const gate = (id: string, ok: boolean, docSensitive = false) =>
  toGateResult({ id, docSensitive }, ok, '')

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

  it('非 docs、非 ack 的门禁红 → 真断', () => {
    const r = judgeStep({ mergeStatus: 'DOCS_RESOLVED', gates: [gate('build', false, false)] })
    expect(r.verdict).toBe('broken')
  })

  it('★ 真断优先于待确认：build 红 + surface 待确认 → broken，不能被稀释成 needs-ack', () => {
    const r = judgeStep({
      mergeStatus: 'OK',
      gates: [gate('build', false), toGateResult({ id: 'surface', ackSensitive: true }, false, '')],
    })
    expect(r.verdict).toBe('broken')
    expect(r.reasons).toEqual(['build'])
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

describe('judgeStep — 待人工确认（needs-ack）', () => {
  it('surface 因「高风险变更待确认」红 → needs-ack，不冒充真断', () => {
    // 2026-12-08 实测：#110 那级 surface 报「jti 地址被改」，
    // 实为 #101 有意把核心资产 jti 从 v1 地址改到 v2 地址（12-07 已链上核实）。
    // 脚本无法分辨「回退」与「有意修改」，所以只能说「需要人看一眼」。
    const r = judgeStep({
      mergeStatus: 'DOCS_RESOLVED',
      gates: [toGateResult({ id: 'surface', ackSensitive: true }, false, '')],
    })
    expect(r.verdict).toBe('needs-ack')
    expect(r.reasons).toEqual(['surface'])
  })

  it('needs-ack 不进 broken 计数（否则阶梯结论会被待确认项污染）', () => {
    const s = summarizeLadder([
      { label: 'a', mergeStatus: 'OK', gates: [], judgement: judgeStep({ mergeStatus: 'OK', gates: [toGateResult({ id: 'surface', ackSensitive: true }, false, '')] }) },
    ])
    expect(s.broken).toBe(0)
    expect(s.needsAck).toBe(1)
    expect(s.firstNeedsAck).toBe('a')
  })
})

describe('toGateResult — 接线（2026-12-08 真实踩到的漏抄）', () => {
  /**
   * 这一组守的是「flag 必须活着从 GATES 定义走到 judgeStep」。
   * 第一版 runGate 手写返回对象，只抄了 docSensitive、漏了 ackSensitive，
   * 于是 needs-ack 分支永远进不去，14 级里 2 级照旧报「真断」。
   * 而当时单测全绿——因为测试直接构造 gate 对象传给 judgeStep，绕过了 runGate。
   * 结论：判断函数测得再细，接线错了照样静默出错。
   */
  it('ackSensitive 穿过 runGate 保留', () => {
    const def = { id: 'surface', ackSensitive: true, docSensitive: false }
    expect(toGateResult(def, false, 'x').ackSensitive).toBe(true)
  })

  it('docSensitive 穿过 runGate 保留', () => {
    expect(toGateResult({ id: 'roadmap', docSensitive: true }, false, 'x').docSensitive).toBe(true)
  })

  it('未声明的 flag 归为 false，不产生 undefined 参与判断', () => {
    const r = toGateResult({ id: 'build' }, true, '')
    expect(r.docSensitive).toBe(false)
    expect(r.ackSensitive).toBe(false)
  })

  it('GATES 里 surface 确实带 ackSensitive、roadmap/parity 确实带 docSensitive', () => {
    // 直接断言配置本身，防止有人「优化」掉那个 flag
    for (const key of ['fast', 'full'] as const) {
      const byId = Object.fromEntries(GATES[key].map((g) => [g.id, g])) as Record<string, (typeof GATES)['fast'][number]>
      expect(byId.surface.ackSensitive, `${key}.surface`).toBe(true)
      expect(byId.roadmap.docSensitive, `${key}.roadmap`).toBe(true)
      expect(byId.parity.docSensitive, `${key}.parity`).toBe(true)
    }
  })

  it('端到端：surface 红经 toGateResult 后判为 needs-ack（不是 broken）', () => {
    const def = GATES.fast.find((g) => g.id === 'surface')!
    const r = judgeStep({ mergeStatus: 'OK', gates: [toGateResult(def, false, 'jti 地址被改')] })
    expect(r.verdict).toBe('needs-ack')
  })
})

describe('vitest 必须拆成「代码」与「读 docs」两档（2026-12-08 假警报 9 次）', () => {
  it('vitest 排除掉全部 DOC_SPECS', () => {
    for (const key of ['fast', 'full'] as const) {
      const vitest = GATES[key].find((g) => g.id === 'vitest')
      if (!vitest) continue
      const cmd = vitest.cmd ?? []
      const excludes = cmd.flatMap((a, i, arr) => (arr[i - 1] === '--exclude' ? [a] : []))
      for (const spec of DOC_SPECS) {
        expect(excludes, `${key}.vitest 应排除 ${spec}`).toContain(spec)
      }
    }
  })

  it('★ vitest 必须显式写回 node_modules / dist 排除项', () => {
    // --exclude 会**替换** vitest 默认排除表。漏写这两条会去扫依赖目录，
    // 表现为极慢或直接报错——而且是在 --full 档才暴露，最容易在提交前看不出来。
    const vitest = GATES.full.find((g) => g.id === 'vitest')!
    expect(vitest.cmd).toContain('**/node_modules/**')
    expect(vitest.cmd).toContain('**/dist/**')
  })

  it('vitestDocs 只跑 DOC_SPECS，且标为 docSensitive', () => {
    const g = GATES.full.find((x) => x.id === 'vitestDocs')!
    expect(g.docSensitive).toBe(true)
    for (const spec of DOC_SPECS) expect(g.cmd).toContain(spec)
  })

  it('DOC_SPECS 全部是真实存在的 spec 文件', () => {
    // 写错路径 = 那个门禁静默什么都不跑 = 又一处假绿
    for (const spec of DOC_SPECS) expect(existsSync(spec), spec).toBe(true)
  })

  it('端到端：文档冲突一级上 vitestDocs 红 → doc-artifact；vitest 红 → broken', () => {
    const doc = GATES.full.find((g) => g.id === 'vitestDocs')!
    const code = GATES.full.find((g) => g.id === 'vitest')!
    expect(judgeStep({ mergeStatus: 'DOCS_RESOLVED', gates: [toGateResult(doc, false, '')] }).verdict).toBe('doc-artifact')
    expect(judgeStep({ mergeStatus: 'DOCS_RESOLVED', gates: [toGateResult(code, false, '')] }).verdict).toBe('broken')
  })
})

describe('judgeStep — 跳过的门禁', () => {
  it('skipped 的门禁记为 ok:true，不拖累判定', () => {
    // 2026-12-08 实测：explorer-v2 上 parity/surface 脚本还不存在，
    // 若把「工具不存在」当失败，第 1 级就会假红，整条阶梯结论作废。
    const r = judgeStep({
      mergeStatus: 'OK',
      gates: [{ ...toGateResult({ id: 'parity', docSensitive: true }, true, ''), skipped: true }, gate('roadmap', true, true)],
    })
    expect(r.verdict).toBe('green')
  })
})

describe('summarizeLadder', () => {
  const step = (verdict: StepVerdict, label: string): LadderStep => ({
    label,
    mergeStatus: 'OK',
    gates: [],
    judgement: { verdict, reasons: [] },
  })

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

// @vitest-environment node
// 切换判据门禁接线（2026-12-16）
//
// 守的形态与 tests/address-label-wiring.spec.ts 同类，但守的对象是 CI 工作流：
// 「检查器写好了，但没人跑它」。
//
// 事实依据：
//   docs/switchover-plan.md §一 把两条命令写成切换硬前置的**判定方式**——
//     1 | 对等清单 missing=0 / partial=0 | npm run check:parity
//     2 | v2 存量功能面无回退            | npm run check:surface
//   但 .github/workflows/pr-validation.yml 的顺序步骤里只有
//     node scripts/check-feature-roadmap.ts / npm test / check:baseline / build
//   → 两条门禁在 CI 上**从未执行**。本地跑绿靠自觉，PR 上退化了也没人拦。
//   这与 #76 / #109 记录过的盲区同型：判据存在 ≠ 判据被执行。
//
// 这里断言的是「CI 确实会执行它们」，不是「脚本本身正确」
// （脚本正确性由 tests/v1-parity.spec.ts 与 tests/v2-surface.spec.ts 分别负责）。
// 判据刻意做窄：只认同一条 run 步骤里的真实命令调用，
// 不接受在注释里提一句 `npm run check:parity` 就算接线（否则把命令注释掉仍全绿）。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..')
const WORKFLOW = resolve(ROOT, '.github/workflows/pr-validation.yml')

/** 抽出某 job 的 steps 区块（按 6 空格缩进的 `- name:` 切分），返回每个 step 的文本。 */
function stepsOf(workflowSource: string): string[][] {
  const lines = workflowSource.split('\n')
  const jobs: string[][] = []
  let currentJob: string[] | null = null
  let currentStep: string[] | null = null
  for (const line of lines) {
    if (/^\s{2}[A-Za-z0-9_-]+:\s*$/.test(line)) {
      // 顶层 job（2 空格缩进）→ 开新 job
      if (currentStep && currentJob) currentJob.push(currentStep.join('\n'))
      if (currentJob) jobs.push(currentJob)
      currentJob = []
      currentStep = null
      continue
    }
    if (!currentJob) continue
    if (/^\s{6}-\s+(name|uses|run):/.test(line)) {
      if (currentStep) currentJob.push(currentStep.join('\n'))
      currentStep = [line]
      continue
    }
    if (currentStep) currentStep.push(line)
  }
  if (currentStep && currentJob) currentJob.push(currentStep.join('\n'))
  if (currentJob) jobs.push(currentJob)
  return jobs
}

/** 所有 step 里 `run:` 的**命令文本**（去注释行），不是整段 YAML 文本。 */
function runCommands(step: string): string {
  const lines = step.split('\n')
  const out: string[] = []
  let inRun = false
  for (const line of lines) {
    if (/^\s*run:\s*/.test(line)) {
      inRun = true
      out.push(line.replace(/^\s*run:\s*/, ''))
      continue
    }
    if (!inRun) continue
    // 后续行：若缩进回落到 step 字段层级则结束 run 块
    if (/^\s{6}-\s+/.test(line) || /^\s{6}[a-z-]+:/.test(line)) { inRun = false; continue }
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue // 注释不算
    out.push(trimmed)
  }
  return out.join('\n')
}

const workflow = readFileSync(WORKFLOW, 'utf8')
const allSteps = stepsOf(workflow).flat()

describe('PR CI 必须真实执行切换判据的两条门禁', () => {
  it('check:parity（v1 对等清单）出现在某个 run 步骤的命令里', () => {
    const hits = allSteps.filter(step => /npm run check:parity/.test(runCommands(step)))
    expect(hits.length, 'pr-validation.yml 里没有执行 npm run check:parity').toBeGreaterThan(0)
  })

  it('check:surface（v2 存量面未回退）出现在某个 run 步骤的命令里', () => {
    const hits = allSteps.filter(step => /npm run check:surface/.test(runCommands(step)))
    expect(hits.length, 'pr-validation.yml 里没有执行 npm run check:surface').toBeGreaterThan(0)
  })

  it('两条门禁必须在 build 之前跑（失败即阻断，不浪费构建）', () => {
    const cmds = allSteps.map(runCommands)
    const parityIdx = cmds.findIndex(c => /npm run check:parity/.test(c))
    const surfaceIdx = cmds.findIndex(c => /npm run check:surface/.test(c))
    const buildIdx = cmds.findIndex(c => /npm run build/.test(c))
    expect(parityIdx).toBeGreaterThan(-1)
    expect(buildIdx).toBeGreaterThan(-1)
    expect(buildIdx).toBeGreaterThan(parityIdx)
    expect(buildIdx).toBeGreaterThan(surfaceIdx)
  })

  it('两条门禁不得用 continue-on-error / `|| true` 吞掉退出码', () => {
    const gateSteps = allSteps.filter(step => {
      const c = runCommands(step)
      return /check:parity|check:surface/.test(c)
    })
    expect(gateSteps.length).toBeGreaterThan(0)
    for (const step of gateSteps) {
      expect(step).not.toMatch(/continue-on-error:\s*true/)
      expect(runCommands(step)).not.toMatch(/\|\|\s*true/)
    }
  })

  it('反向验证：注释行内提及命令不算接线（解析器只在 run 命令里匹配）', () => {
    const fakeStep = [
      '      - name: 假装跑门禁',
      '        # 下面这行被注释了：npm run check:parity',
      '        run: echo hi',
    ].join('\n')
    expect(runCommands(fakeStep)).not.toContain('check:parity')
  })
})

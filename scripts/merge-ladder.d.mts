// 给 tests/ 用的类型声明（scripts/ 是 .mjs，TS 默认 TS7016 —— 2026-12-08 build EXIT 2 抓到的，
// 和 2026-12-05 merge-rehearsal.d.mts 同一个坑，所以照同一套办法处理）。
// 与 scripts/merge-ladder.mjs 的实际导出一一对应，改导出时请同步这里。

export type StepVerdict =
  | 'green' // 本级全部门禁通过
  | 'doc-artifact' // 只有读 docs 的门禁红，且本级发生过文档冲突（阶梯自己丢文档造成）
  | 'needs-ack' // surface 报「高风险变更待确认」，需人看 tail 判断是回退还是有意改
  | 'broken' // build 等非 docs 门禁红，真问题
  | 'blocked' // 代码冲突 / 分支不存在

export type MergeStatus = 'OK' | 'DOCS_RESOLVED' | 'CONFLICT' | 'MISSING' | 'ALREADY'

export interface GateDef {
  id: string
  /** 实际执行的命令；toGateResult / judgeStep 用不到它，测试里可省 */
  cmd?: string[]
  /** 读 docs/ 清单做断言：只在 DOCS_RESOLVED 级上失败时才算失真 */
  docSensitive?: boolean
  /** 会因「高风险变更待确认」而红，脚本无法判断是否有意：记为 needs-ack 而非 broken */
  ackSensitive?: boolean
  /** 该门禁依赖的脚本路径；不存在时记 skipped 而不是 failed */
  needs?: string
}

export interface GateResult {
  id: string
  ok: boolean
  docSensitive: boolean
  ackSensitive: boolean
  tail: string
  skipped?: boolean
}

export interface Judgement {
  verdict: StepVerdict
  reasons: string[]
}

export interface LadderStep {
  label: string
  mergeStatus: MergeStatus
  conflicts?: string[]
  gates: GateResult[]
  judgement: Judgement
}

export interface LadderSummary {
  total: number
  green: number
  docArtifact: number
  needsAck: number
  broken: number
  blocked: number
  firstBroken: string | null
  firstNeedsAck: string | null
  firstBlocked: string | null
}

/** 会读 docs/ 清单做断言的 spec，必须从 vitest 档排除、单独放进 vitestDocs 档 */
export const DOC_SPECS: string[]
export const GATES: { fast: GateDef[]; full: GateDef[] }

export function parseConflicts(output: string): string[]
export function classifyConflicts(files: readonly string[]): { docs: string[]; code: string[] }
export function isAlreadyMerged(counts: string): boolean

export function parseBranchArgs(argv: string[]): string[]
export function prNumberOf(label: string): number
export function toGateResult(gate: GateDef, ok: boolean, out: string): GateResult
export function judgeStep(input: { mergeStatus: MergeStatus; gates: GateResult[] }): Judgement
export function summarizeLadder(steps: LadderStep[]): LadderSummary

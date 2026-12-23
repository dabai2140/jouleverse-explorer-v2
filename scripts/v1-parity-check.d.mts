// 给 tests/ 用的类型声明（scripts/ 是 .mjs，TS 默认会报 TS7016）。
// 与 scripts/v1-parity-check.mjs 的实际导出一一对应，改导出时请同步这里。
export interface V1Route { path: string; templateUrl: string; controller: string | null }
export interface ParityEntry {
  v1Path: string
  v1Template?: string
  v2Paths: string[]
  status: 'full' | 'partial' | 'missing'
  gaps?: string[]
  expectV2Path?: string
}
export interface ParityManifest {
  routes: ParityEntry[]
  staticTools: ParityEntry[]
  summary: Record<string, number>
  summaryStaticTools: Record<string, number>
}
export interface EntryError extends Error { }
export function parseV1Routes(source: string): V1Route[]
export function normalizeV1Path(path: string): string
export function parseV2Routes(source: string): string[]
export function diffRouteSets(a: Array<{ path: string }>, b: Array<{ path: string }>): string[]
export function checkEntry(entry: Partial<ParityEntry> & { v1Path: string, status: string }, v2Routes: string[]): string[]
export function checkManifest(
  manifest: { routes: Array<Partial<ParityEntry> & { v1Path: string, status: string }>, staticTools?: Array<Partial<ParityEntry> & { v1Path: string, status: string }>, summary?: Record<string, number>, summaryStaticTools?: Record<string, number> },
  v1RoutePaths: string[],
  v2RoutePaths: string[],
): {
  errors: string[]
  staleHints: string[]
  actual: Record<string, number>
  actualStatic: Record<string, number>
  switchReady: { ready: boolean, pending: Array<ParityEntry & { group: string }> }
}
export function isSwitchReady(manifest: ParityManifest): { ready: boolean, pending: Array<ParityEntry & { group: string }> }
export function countByStatus(entries: Array<{ status: string }>): Record<string, number>
export function guessV2Path(v1Path: string): string | null
export function renderMarkdownTable(manifest: ParityManifest): string

// ── 2026-12-18：人读版 §2.1 表 vs manifest 的 drift 检查 ──
export function extractChecklistSection(markdown: string): string | null
export function checkChecklistTable(
  markdown: string,
  manifest: unknown,
): { errors: string[] }
export interface LastVerified { date?: string; v2Commit?: string; note?: string }
export function readGitBehind(commit: string | undefined, cwd?: string): number | null
export function lastVerifiedNotice(
  lastVerified: LastVerified | undefined,
  options: { behind?: number | null },
): string | null

// ── 2026-12-23：§2.3 字段级清单「引用即校验」 ──
export const FIELD_REF_ALLOW: Map<string, string>
export function extractFieldSection(markdown: string): string | null
export function fieldFileRefs(markdown: string): string[] | null
export function checkFieldRefs(
  markdown: string,
  root: string,
  opts?: { exists?: (p: string) => boolean },
): { errors: string[]; refs: number }

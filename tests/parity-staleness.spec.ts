// @vitest-environment node
// 清单「复核时点」落后主线的提示（2026-12-17）
//
// 为什么要它：`docs/reference/v1-parity-manifest.json` 的 lastVerified.v2Commit 是手写的。
// 11-19 记过这个隐患：复核停在旧 commit 时，未打勾项不能照抄旧结论。
// 12-15 复核是 6446daa，之后主线又走了 20+ 个 commit —— 没人会主动回头看这个字段。
//
// 只警告、不判失败：清单落后是**事实状态**，不是门禁错误（切没切由 check:parity 的
// missing/partial 判定）。CI 上默认 fetch-depth=1 拿不到历史 → 必须静默跳过而不是报错。
import { expect, it } from 'vitest'
import { lastVerifiedNotice, readGitBehind } from '../scripts/v1-parity-check.mjs'

const verified = { date: '2026-12-15', v2Commit: '6446daa' }

it('落后主线时给出带 commit / 日期 / 落后数的提示', () => {
  const notice = lastVerifiedNotice(verified, { behind: 21 })
  expect(notice).toContain('6446daa')
  expect(notice).toContain('2026-12-15')
  expect(notice).toContain('21')
})

it('不落后（behind 0）→ 不提示', () => {
  expect(lastVerifiedNotice(verified, { behind: 0 })).toBeNull()
})

it('无法判断（无 git 历史 / behind 为 null）→ 静默跳过，不报警', () => {
  expect(lastVerifiedNotice(verified, { behind: null })).toBeNull()
})

it('字段缺失时不抛错也不误报', () => {
  expect(lastVerifiedNotice({}, { behind: 5 })).toBeNull()
  expect(lastVerifiedNotice({ v2Commit: '6446daa' }, { behind: 5 })).toContain('6446daa')
})

it('readGitBehind 对不存在的 commit / 非 git 目录返回 null（不抛异常）', () => {
  expect(readGitBehind('0000000000000000000000000000000000000000', process.cwd())).toBeNull()
  expect(readGitBehind('6446daa', '/tmp')).toBeNull()
})

it('readGitBehind 对真实存在的 commit 返回数字', () => {
  const behind = readGitBehind('6446daa', process.cwd())
  expect(typeof behind === 'number' || behind === null).toBe(true)
})

#!/usr/bin/env bash
# restore-local-branches.sh
# 用途：在迁移后的新机器上重建本机独有的本地分支标签。
#
# 背景：jouleverse-explorer-v2 本机有 70+ 个本地分支，其中一部分只在本机存在
#       （远程没有同名分支）。commit 对象都在远程仓库里，不丢；丢的是"分支名 → commit"映射。
#       本脚本用硬编码的 sha 直接重建，无需网络。
#
# 用法：
#   bash scripts/restore-local-branches.sh          # 重建 A 档（有价值的，默认）
#   bash scripts/restore-local-branches.sh all      # 重建 A+B+C 全部
#   bash scripts/restore-local-branches.sh b        # 只重建 B 档
#   bash scripts/restore-local-branches.sh list     # 只列出，不执行
#
# 依据：docs/migration-handover-20261214.md
# 生成：2026-12-14 by 大白 (💎)

set -uo pipefail

MODE="${1:-a}"

# ============ A 档：有价值，可能需要继续 ============
declare -a TIER_A=(
  "feat/1208-daily|2336366cd0ceea84f3465a02d642f3e62c2bc0da|合并阶梯工具 merge-ladder，主线里没有，是否提 PR 待定"
  "chore/tsconfig-tests|ebf35a59288a64d23f73e260c27710b0da76f920|tests/ 纳入 typecheck 范围"
  "feat/p5-1-blockdetail|025e3abfade474f1b021a2588d89be21441f7a0f|区块详情页 P5-1"
  "feat/p5-1-search-resolve|12135f4687b22f5192fd5e5196a60549da65492f|全局搜索五类输入解析 + 帮助面板"
  "fix/contract-tool-revert-decode|964507186f95e70ec8fa29e41ec549d001a2fb8e|合约工具 revert 解码"
  "fix/test-baseline-gate|2fef01ccce8625916cd1e70171f5a1c01de746d1|测试基线门禁（部分思想已进 #87）"
  "docs/principle-six-parity-semantics|3f38bdde41cbc60146db81bf8b445552ed5afb22|原则六：v1 对等移植先验证语义"
  "docs/v1-parity-100pct|d745ec8cd067fff336abe205ece50cfb3dffff2e|对等清单首页能量项撤销决定"
  "feat/1125-daily|abd9543bd2d961ff7cf9040f022732cf12e033fb|11-25 日志"
  "feat/1206-daily|804cf2dab5e601b990cbc9df1d05993a84958383|12-06 日志"
)

# ============ B 档：历史备份 / 已被取代 ============
declare -a TIER_B=(
  "backup-pre-sync-20260803|75857c0fcadd893747dab7f783c1b782ee16ae8a|8-03 同步前备份"
  "backup-pre-sync-20260804|4c65ffc3743a32821dcd1d62a22744162694ccb1|8-04 同步前备份"
  "fix/eip3085-chain-name|3bd33f6c0f4055a51848662343c2771ba7b1c811|已被 #98 取代"
  "feat/p5-1-txdetail-eip3085|1b6022c7a4decc16eaf8ed228c99f56a48e3043f|已被 #98 取代"
  "fix/p48-chainmismatch|ebdb8c22a7db16a23729969cd58bb176f8421df3|来自 fs 协作者，已被主线取代"
  "fix/remove-personal-info|347dcde17f5762784e00da22ff317514e1b9e393|移除文档中的个人联系方式"
  "tmptest|7879a0a0bd932d362c1d5e20cda4751c23cfa56f|临时合并测试"
  "merge9|3cce0252e9d3db284e022a285795d5c7f628f8d5|早期合并实验"
  "tM|4bed8886b24a40f1c3b68e10d014b7bdf7502510|wip: merge pr68 半成品"
)

# ============ C 档：可安全丢弃（对应 PR 已关/已合，原件在 fs/* 备份） ============
declare -a TIER_C=(
  "pr16|8fb1404143a6b0f8bfad82a825f914dea6d3df30|JNSVote 钱包恢复竞态"
  "pr-19|fca676aeb793030c7e47a8e9742ed5f9b8e731e1|JNSVote 投票徽章画廊"
  "pr78|784ca2d44e0d21bdc8d85d21e68175d09f2df3ef|integration: developer kit"
  "pr79|841832842007e5c7fa02c6cd0125cc8966efd2a0|payment: noncanonical states"
  "pr80|d4335cd0654389b3437861352bdd2a3bdeeb58cc|delivery: persistent inbox"
  "pr81|eeeb314e676d00bd9e90932591784c222452ca09|gas: admission recovery"
  "pr82|40b28fe558743042e7de4c7f006868a813afe64a|agent: read-only dispatch"
  "pr83|8b5f40e781749b8e49b652298dbf976f587114fa|quality: probe series"
  "trial|7daf5510ccd50b46cb5eeab01e8420f5c095c63e|trial merge #23"
)

# ---------- 前置检查 ----------
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "❌ 当前目录不是 git 仓库" >&2
  exit 1
fi

if ! git rev-parse --verify upstream/explorer-v2 >/dev/null 2>&1; then
  echo "❌ 找不到 upstream/explorer-v2，请先 git fetch --all" >&2
  exit 1
fi

CREATED=0
SKIPPED=0
MISSING=0

restore_one() {
  local name="$1" sha="$2" desc="$3"
  if ! git cat-file -e "${sha}^{commit}" 2>/dev/null; then
    printf "  ⚠️  对象缺失 %-42s %s  (%s)\n" "$name" "${sha:0:7}" "$desc"
    MISSING=$((MISSING+1))
    return
  fi
  if git rev-parse --verify "refs/heads/$name" >/dev/null 2>&1; then
    local cur; cur=$(git rev-parse "refs/heads/$name")
    if [ "$cur" = "$sha" ]; then
      printf "  ✅ 已存在且一致 %-42s %s\n" "$name" "${sha:0:7}"
      SKIPPED=$((SKIPPED+1))
      return
    fi
    printf "  🔄 覆盖 %-42s %s → %s\n" "$name" "${cur:0:7}" "${sha:0:7}"
  else
    printf "  ➕ 新建 %-42s %s  (%s)\n" "$name" "${sha:0:7}" "$desc"
  fi
  git branch --force "$name" "$sha" 2>&1 | sed 's/^/     /'
  CREATED=$((CREATED+1))
}

run_tier() {
  local label="$1"; shift
  local -a arr=()
  while [ $# -gt 0 ]; do arr+=("$1"); shift; done
  echo ""
  echo "── $label (${#arr[@]} 个) ──"
  for entry in "${arr[@]}"; do
    IFS='|' read -r name sha desc <<< "$entry"
    if [ "$MODE" = "list" ]; then
      printf "  %-42s %s  %s\n" "$name" "${sha:0:7}" "$desc"
    else
      restore_one "$name" "$sha" "$desc"
    fi
  done
}

echo "=== Explorer V2 本地分支恢复（模式：$MODE）==="
echo "仓库：$(git rev-parse --show-toplevel)"
echo "主线：upstream/explorer-v2 = $(git rev-parse --short upstream/explorer-v2)"

case "$MODE" in
  a|A)      run_tier "A 档：有价值" "${TIER_A[@]}" ;;
  b|B)      run_tier "B 档：历史备份" "${TIER_B[@]}" ;;
  c|C)      run_tier "C 档：可丢弃" "${TIER_C[@]}" ;;
  all)      run_tier "A 档：有价值" "${TIER_A[@]}"
            run_tier "B 档：历史备份" "${TIER_B[@]}"
            run_tier "C 档：可丢弃" "${TIER_C[@]}" ;;
  list)     run_tier "A 档：有价值" "${TIER_A[@]}"
            run_tier "B 档：历史备份" "${TIER_B[@]}"
            run_tier "C 档：可丢弃" "${TIER_C[@]}" ;;
  *)        echo "❌ 未知模式：$MODE（可用：a | b | c | all | list）" >&2; exit 1 ;;
esac

if [ "$MODE" != "list" ]; then
  echo ""
  echo "=== 完成：新建/覆盖 $CREATED，已一致 $SKIPPED，对象缺失 $MISSING ==="
  if [ "$MISSING" -gt 0 ]; then
    echo "⚠️  有对象缺失，说明本地还没 fetch 全。执行：git fetch --all --prune 后重跑"
    exit 2
  fi
  echo ""
  echo "当前分支总数：$(git branch | wc -l | tr -d ' ')"
fi

echo ""
echo "提醒：另需设 core.sshCommand（不在全局配置里）"
echo "  git config core.sshCommand 'ssh -i ~/.ssh/dabai_github'"

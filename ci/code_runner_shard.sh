#!/usr/bin/env bash
# code_runner_shard.sh all|skills|looks|rest, from apps/code-runner: the suite, or one of three CI shards of it.
set -euo pipefail
file=test/skill-scripts.test.mjs
# One later test reads what these runs made, so they stay in one shard.
per_skill='^every script of |carries the design system'
case "${1:-}" in
  all) selected=(test/*.test.mjs) ;;
  skills) selected=(--test-name-pattern="$per_skill" "$file") ;;
  looks) selected=(--test-skip-pattern="$per_skill" "$file") ;;
  rest) mapfile -t selected < <(printf '%s\n' test/*.test.mjs | grep -vx "$file") ;;
  *) echo "usage: $0 all|skills|looks|rest" >&2; exit 2 ;;
esac
exec node --test --test-concurrency=1 "${selected[@]}"

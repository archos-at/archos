#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
min_free_mb="${CHECKOUT_MIN_FREE_MB:-4096}"

say() { printf 'checkout: %s\n' "$*" >&2; }
die() { say "$*"; exit 1; }

venv_bin() {
  [ ! -L "$root/.venv" ] ||
    die "$root/.venv is a link to $(readlink "$root/.venv"): it would run that checkout's packages, not this one's. Fix: task setup"
  local bin
  for bin in "$root/.venv/bin" "$root/.venv/Scripts"; do
    if [ -d "$bin" ]; then echo "$bin"; return; fi
  done
  die "$root has no .venv: a git worktree starts without one. Fix: task setup"
}

run() {
  local bin
  bin="$(venv_bin)"
  PATH="$bin:$PATH" exec "$@"
}

own() {
  local manifest link
  for link in "$root/.venv" "$root/packages/ifc-spatial-py/.venv"; do
    drop_link "$link"
  done
  while IFS= read -r manifest; do
    drop_link "$root/$(dirname "$manifest")/node_modules"
  done < <(git -C "$root" ls-files 'package.json' '*/package.json')
  installed && return
  local free_mb
  free_mb="$(df -Pm "$root" | awk 'NR==2 {print $4}')"
  [ "$free_mb" -ge "$min_free_mb" ] ||
    die "${free_mb} MB free under $root, $min_free_mb MB needed: an install cut short by a full disk counts as complete afterwards. Fix: free disk, then task setup"
}

drop_link() {
  [ -L "$1" ] || return 0
  say "$1 was a link to $(readlink "$1"); this checkout gets its own"
  rm "$1"
}

installed() { [ -d "$root/.venv" ] && [ -d "$root/apps/workspace/node_modules" ]; }

first_session() {
  local git_dir log started
  git_dir="$(git -C "$root" rev-parse --absolute-git-dir)"
  [ "$git_dir" != "$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)" ] || return 0
  ! installed || return 0
  command -v task >/dev/null ||
    { say "$root is a fresh worktree and no task is on PATH. Fix: install go-task (.tool-versions pins it), then task setup"; return 0; }
  log="$git_dir/setup.log"
  started=$SECONDS
  if (cd "$root" && task setup) >"$log" 2>&1 && installed; then
    say "$root was a fresh worktree: task setup made it whole in $((SECONDS - started)) s (log $log)"
  else
    say "$root is a fresh worktree and task setup did not finish (log $log). Fix what the log names, then task setup"
  fi
}

hook_names=(pre-commit reference-transaction)

hooks_dir() {
  echo "$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)/hooks"
}

hooks() {
  local dir name
  dir="$(hooks_dir)"
  mkdir -p "$dir"
  for name in "${hook_names[@]}"; do
    cp "$root/scripts/checkout/git-hooks/$name" "$dir/$name"
    chmod +x "$dir/$name"
  done
}

check() {
  local whole=0 dir bin name
  if bin="$(venv_bin)"; then
    PATH="$bin:$PATH" python "$root/scripts/checkout/venv_state.py" || whole=1
    uv sync --project "$root" --check --frozen --group dev >/dev/null 2>&1 ||
      { say "$root/.venv is behind uv.lock"; whole=1; }
  else
    whole=1
  fi
  [ -d "$root/packages/ifc-spatial-py/.venv" ] && [ ! -L "$root/packages/ifc-spatial-py/.venv" ] ||
    { say "packages/ifc-spatial-py has no .venv of its own"; whole=1; }
  for dir in apps/workspace apps/website apps/cms deploy/pulumi deploy/pulumi/policy; do
    node "$root/apps/workspace/scripts/check-install.mjs" "$root/$dir" || whole=1
  done
  [ -n "$(ls -A "$root/.claude/skills" 2>/dev/null)" ] || { say "no agent skills are installed"; whole=1; }
  for name in "${hook_names[@]}"; do
    cmp -s "$root/scripts/checkout/git-hooks/$name" "$(hooks_dir)/$name" || { say "the $name git hook is missing or old"; whole=1; }
  done
  [ "$whole" -eq 0 ] || die "$root is not whole. Fix: task setup"
  say "$root is whole"
}

command="${1:-}"
[ "$#" -eq 0 ] || shift
case "$command" in
  run) run "$@" ;;
  own) own ;;
  hooks) hooks ;;
  check) check ;;
  first-session) first_session ;;
  *) die "usage: checkout.sh own | hooks | check | first-session | run <command> [arguments]" ;;
esac

#!/usr/bin/env bash
# side-by-side.sh LINE...: runs each line of shell at once, shows what each printed in the order given and fails if one of them did.
set -euo pipefail
set -m

dir="$(mktemp -d)"
pids=()
stop() {
  local pid
  for pid in "${pids[@]}"; do kill -- "-$pid" 2>/dev/null || true; done
}
trap 'rm -rf "$dir"' EXIT
trap 'stop; exit 130' INT TERM

for line in "$@"; do
  bash -c "$line" >"$dir/${#pids[@]}.log" 2>&1 </dev/null &
  pids+=("$!")
done

status=0
n=0
for line in "$@"; do
  code=0
  wait "${pids[$n]}" || code=$?
  printf '\n==> %s (exit %s)\n' "$line" "$code"
  cat "$dir/$n.log"
  [ "$code" -eq 0 ] || status=1
  n=$((n + 1))
done
exit "$status"

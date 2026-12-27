#!/usr/bin/env bash
# Usage: run-explained.sh <command...>
# Runs the command with its output shown and its exit code kept; when it fails,
# explain-failure.mjs ends the log with the cause and the command that fixes it.
set -uo pipefail

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
"$@" 2>&1 | tee "$log"
code="${PIPESTATUS[0]}"
[ "$code" -eq 0 ] || node "$(dirname "${BASH_SOURCE[0]}")/explain-failure.mjs" "$log" || true
exit "$code"

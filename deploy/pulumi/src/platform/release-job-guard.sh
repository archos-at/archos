#!/usr/bin/env bash
# ACTIONS_RUNNER_HOOK_JOB_STARTED of the release runners: ends any job that is not a trusted run before its first step.
trusted_repository=archos-at/archos
trusted_ref='^refs/heads/(develop|prod|release/.+)$'

# Exiting non-zero is not enough: `if: always()` and `pre:` steps run after a failed hook. The worker runs every step.
refuse() {
  trap - EXIT
  echo "::error::This runner takes only trusted runs, and this is not one: $1."
  sleep 3 || true
  kill -KILL "$PPID"
  exit 1
}
trap 'refuse "the check itself failed"' EXIT
trap '' HUP INT TERM

[[ ${GITHUB_REPOSITORY:-} == "$trusted_repository" ]] || refuse "repository '${GITHUB_REPOSITORY:-}'"
[[ ${GITHUB_REF:-} =~ $trusted_ref ]] || refuse "ref '${GITHUB_REF:-}'"
case "${GITHUB_EVENT_NAME:-}" in
  push | schedule | workflow_run | workflow_dispatch) ;;
  *) refuse "event '${GITHUB_EVENT_NAME:-}'" ;;
esac
workflow_file="^$trusted_repository/\.github/workflows/[^/@]+\.ya?ml@(.*)\$"
[[ ${GITHUB_WORKFLOW_REF:-} =~ $workflow_file ]] || refuse "workflow '${GITHUB_WORKFLOW_REF:-}'"
[[ ${BASH_REMATCH[1]} =~ $trusted_ref ]] || refuse "workflow '${GITHUB_WORKFLOW_REF:-}'"

trap - EXIT
echo "Trusted run: $GITHUB_EVENT_NAME on $GITHUB_REF."

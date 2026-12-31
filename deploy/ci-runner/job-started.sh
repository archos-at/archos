#!/usr/bin/env bash
# Runs before a job's first step (ACTIONS_RUNNER_HOOK_JOB_STARTED). A hook that fails fails
# the job, so everything here is a head start a job does without, and it always succeeds.
seed=/opt/ci/seed.git

# The workspace becomes a repository holding a recent commit of the default branch, so that
# actions/checkout fetches only what is newer. Its own repository only.
seed_workspace() {
  local workspace="${GITHUB_WORKSPACE:-}"
  [ -n "$workspace" ] && [ ! -e "$workspace/.git" ] || return 0
  [ "$(git config -f "$seed/config" --get remote.origin.url 2>/dev/null)" = "${GITHUB_SERVER_URL:-}/${GITHUB_REPOSITORY:-}" ] || return 0
  mkdir -p "$workspace" && cp -r "$seed" "$workspace/.git" || rm -rf "$workspace/.git"
}

# The local stack looks for its object store under ~/.cache, where the pod's scratch is mounted.
link_downloads() {
  local weed version
  for weed in /opt/seaweedfs/*/weed; do
    version="$(basename "$(dirname "$weed")")"
    mkdir -p "$HOME/.cache/seaweedfs/$version" && ln -sfn "$weed" "$HOME/.cache/seaweedfs/$version/weed"
  done
}

seed_workspace
link_downloads
exit 0

#!/usr/bin/env bash
# prepare-seed.sh DIR URL: turns a shallow bare clone into what a job's workspace starts from:
# HEAD detached at its commit, no branches, origin set to URL as actions/checkout spells it, so
# that checkout keeps the repository and fetches only what is newer.
set -euo pipefail
dir=$1 url=$2
[ -f "$dir/HEAD" ] || exit 0
cd "$dir"
commit="$(git rev-parse HEAD)"
git config core.bare false
git update-ref --no-deref HEAD "$commit"
git for-each-ref --format='delete %(refname)' | git update-ref --stdin
# Outside refs/remotes: nothing may take this old commit for the branch it came from.
git update-ref refs/ci-seed/tip "$commit"
git config --remove-section remote.origin 2>/dev/null || true
git remote add origin "$url"
git repack -adq
rm -rf hooks logs FETCH_HEAD
git fsck --connectivity-only --no-dangling

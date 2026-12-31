#!/usr/bin/env bash
# action-archives.sh pins DIR…: the actions that the workflows and composite actions under each
# DIR pin by commit, one "owner/repo sha" per line.
# action-archives.sh fetch PINS OUT: each of them as OUT/<Owner>_<Repo>/<sha>.tar.gz, where the
# runner looks before it downloads (ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE).
#
# Each archive is made from a git fetch of the pinned id: git names every object it receives by
# hashing its content, so a server cannot put anything else under that commit.
set -euo pipefail

pins() {
  grep -rhE --include='*.yml' --include='*.yaml' '^[[:space:]]*(-[[:space:]]+)?uses:' "$@" \
    | sed -nE "s#^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]*[\"']?([A-Za-z0-9_-]+/[A-Za-z0-9_.-]+)(/[^@\"' ]+)?@([0-9a-f]{40})([^0-9a-f].*)?\$#\2 \4#p" \
    | LC_ALL=C sort -u
}

# The repository as GitHub spells it (Azure/login, written azure/login), which is what the runner
# looks up. The commit's feed says it without a token or the API's hourly limit.
spelled() {
  curl -fsSL --retry 3 "https://github.com/$1/commits/$2.atom" \
    | sed -nE "s#.*<id>tag:github.com,2008:/([^<]+)/commits/$2</id>.*#\1#p"
}

fetch() {
  local list=$1 out=$2 work repo sha git name archive
  work="$(mktemp -d)"
  while read -r repo sha; do
    git="$work/$sha.git"
    git init -q --bare "$git"
    local from=(git -C "$git" -c transfer.fsckObjects=true fetch -q --no-tags --depth=1 "https://github.com/$repo" "$sha")
    "${from[@]}" || { sleep 10 && "${from[@]}"; }
    [ "$(git -C "$git" rev-parse 'FETCH_HEAD^{commit}')" = "$sha" ] || { echo "$repo@$sha is not a commit" >&2; return 1; }
    name="$(spelled "$repo" "$sha")"
    [ -n "$name" ] || { echo "GitHub did not say how $repo is spelled" >&2; return 1; }
    archive="$out/${name/\//_}/$sha.tar.gz"
    mkdir -p "$(dirname "$archive")"
    git -C "$git" archive --format=tar.gz --prefix="${name#*/}-$sha/" -o "$archive" "$sha"
    rm -rf "$git"
    echo "$name@$sha $(stat -c %s "$archive") bytes"
  done <"$list"
  rmdir "$work"
}

"$@"

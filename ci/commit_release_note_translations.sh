#!/usr/bin/env bash
# Commits the German a publish run just added to releasenotes/translations/de.json onto develop,
# with [skip ci]: the images of this run already carry it, so the commit changes nothing to test.
# A develop that moved on is merged entry by entry; an entry develop holds wins (a corrected German).
set -euo pipefail

cache=releasenotes/translations/de.json
if git diff --quiet -- "$cache"; then
  echo "No new translation."
  exit 0
fi
ours="$RUNNER_TEMP/de.json"
cp "$cache" "$ours"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git config http.lowSpeedLimit 1000
git config http.lowSpeedTime 15
relnotes=(uv run --no-project --with pyyaml==6.0.3 python scripts/release_notes/cli.py)

for attempt in 1 2 3 4; do
  if ! git fetch -q --depth=1 origin develop; then
    echo "fetch failed (attempt $attempt)"
    sleep $((2 ** attempt))
    continue
  fi
  git checkout -q -f -B release-note-translations origin/develop
  "${relnotes[@]}" keep-translations "$ours"
  if git diff --quiet -- "$cache"; then
    echo "develop already holds these translations."
    exit 0
  fi
  git add "$cache"
  git commit -q -m "docs(release-notes): keep the German of ${BUILT_SHA:0:9} [skip ci]"
  git push -q origin HEAD:develop && exit 0
  echo "push failed (attempt $attempt); merging onto the new tip"
  sleep $((2 ** attempt))
done
echo "::error::could not push the release-note translations to develop" >&2
exit 1

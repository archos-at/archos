# shellcheck shell=bash
# Sourced by defaults.sh: where a checkout's stack lives. The first checkout gets
# local-stack, the next local-stack-1 and so on, and `<place>/checkout` names whose it is.

_places="${LOCAL_STACK_PLACES:-}"
if [ -z "$_places" ]; then
  _places=/var/tmp/local-stack
  [ "$(id -u)" = 0 ] || _places="${XDG_STATE_HOME:-$HOME/.local/state}/local-stack"
fi

place_dir() { if [ "$1" = 0 ]; then echo "$_places"; else echo "$_places-$1"; fi; }

place_owner() { cat "$1/checkout" 2>/dev/null || true; }

place_runs() {
  local file pid
  for file in "$1"/run/*.pid "$1/postgres/data/postmaster.pid"; do
    pid="$(head -n 1 "$file" 2>/dev/null | cut -d' ' -f1 || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then return 0; fi
  done
  return 1
}

# The place this checkout holds, else one nobody had, else one whose checkout is
# gone and which runs nothing. Claims nothing.
find_place() {
  local place dir owner unused="" left=""
  for place in 0 1 2 3 4 5 6 7 8 9; do
    dir="$(place_dir "$place")"
    owner="$(place_owner "$dir")"
    if [ "$owner" = "$REPO_ROOT" ]; then echo "$place"; return; fi
    if [ -d "$dir/checkout.claim" ]; then continue; fi
    if [ -z "$owner" ]; then
      unused="${unused:-$place}"
    elif [ -z "$left" ] && [ ! -d "$owner" ] && ! place_runs "$dir"; then
      left=$place
    fi
  done
  [ -n "$unused$left" ] || { echo "local-stack: ten checkouts have a stack already ($_places*); task local:reset in one you no longer need" >&2; return 1; }
  echo "${unused:-$left}"
}

# claim_place DIR: DIR is this checkout's from now on. Fails when another one
# that exists was faster: two first starts at once find the same place.
claim_place() {
  local dir=$1 owner
  mkdir -p "$dir"
  if [ "$(place_owner "$dir")" != "$REPO_ROOT" ] && mkdir "$dir/checkout.claim" 2>/dev/null; then
    owner="$(place_owner "$dir")"
    if [ ! -d "$owner" ]; then
      echo "$REPO_ROOT" >"$dir/checkout"
      [ -z "$owner" ] || echo "local-stack: $dir was the stack of $owner, which is gone. Its data is still there; task local:reset starts empty" >&2
    fi
    rmdir "$dir/checkout.claim"
  fi
  [ "$(place_owner "$dir")" = "$REPO_ROOT" ]
}

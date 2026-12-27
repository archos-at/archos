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
    if [ -z "$owner" ]; then
      unused="${unused:-$place}"
    elif [ -z "$left" ] && [ ! -d "$owner" ] && ! place_runs "$dir"; then
      left=$place
    fi
  done
  [ -n "$unused$left" ] || { echo "local-stack: ten checkouts have a stack already ($_places*); task local:reset in one you no longer need" >&2; return 1; }
  echo "${unused:-$left}"
}

# One command at a time works on a place. The lock is on descriptor 9 and ends with this process, however it ends.
lock_place() {
  mkdir -p "$1"
  exec 9>>"$1/lock"
  if command -v flock >/dev/null 2>&1; then
    flock -n 9
  else
    perl -MFcntl=:flock -e 'open(my $lock, ">>&=", 9) or die; flock($lock, LOCK_EX | LOCK_NB) or exit 1'
  fi
}

# Until this process has DIR to itself. Fails when the one at work there is another checkout's.
wait_for_place() {
  local dir=$1 owner told=""
  until lock_place "$dir"; do
    owner="$(place_owner "$dir")"
    if [ -z "$owner" ] || [ "$owner" = "$REPO_ROOT" ]; then
      [ -n "$told" ] || echo "local-stack: another command (pid $(cat "$dir/lock")) works on $dir; waiting for it" >&2
      told=1
    elif [ -d "$owner" ]; then
      return 1
    fi
    sleep 0.2
  done
  echo "$$" >"$dir/lock"
}

# claim_place DIR: DIR is this checkout's from now on. Fails when it is by now
# another one's that exists, or still runs the stack of one that is gone.
claim_place() {
  local dir=$1 owner
  wait_for_place "$dir" || return 1
  owner="$(place_owner "$dir")"
  [ "$owner" != "$REPO_ROOT" ] || return 0
  if [ -n "$owner" ]; then
    if [ -d "$owner" ] || place_runs "$dir"; then return 1; fi
    echo "local-stack: $dir was the stack of $owner, which is gone. Its data is still there; task local:reset starts empty" >&2
  fi
  echo "$REPO_ROOT" >"$dir/checkout"
}

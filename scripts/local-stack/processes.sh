# shellcheck shell=bash
# Sourced by local-stack.sh: starting, stopping and waiting for a process, and
# knowing whether one still runs on the code in the checkout.

say() { printf '==> %s\n' "$*" >&2; }
die() { printf 'local-stack: %s\n' "$*" >&2; exit 1; }

port_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# A pid file holds a process's number and when it started: after a reboot the
# number may be another program's, which `stop` must not touch.
pid_of() { cut -d' ' -f1 "$RUN_DIR/$1.pid" 2>/dev/null || true; }

started_at() {
  if [ -d /proc/self ]; then
    sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20
  else
    ps -o lstart= -p "$1" | tr -d ' '
  fi
}

# Alive, and not merely dead with nobody having asked for its exit code yet.
alive() { kill -0 "$1" 2>/dev/null && [[ "$(ps -o stat= -p "$1" 2>/dev/null)" != Z* ]]; }

running() {
  local pid since
  read -r pid since <<<"$(cat "$RUN_DIR/$1.pid" 2>/dev/null)"
  [ -n "$since" ] && alive "$pid" && [ "$since" = "$(started_at "$pid")" ]
}

# Refuse a port someone else holds. Ours (a pid file whose process lives) is fine.
claim_port() {
  local name=$1 port=$2
  if running "$name"; then return 0; fi
  if port_taken "$port"; then
    die "port $port ($name) is taken by another process. Set LOCAL_STACK_*_PORT (defaults.sh) or stop it."
  fi
}

hash_of() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -d' ' -f1; }

# checkout_hash DIR PATH...: the names and contents of the files under the paths
# as they are now, committed or not, without the ones only a test reads.
checkout_hash() {
  local dir=$1 files prefix
  shift
  prefix="$(git -C "$dir" rev-parse --show-prefix 2>/dev/null || true)"
  files="$(
    cd "$dir" || exit
    if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      git ls-files -co --exclude-standard -- "$@"
    else
      find "$@" -type f -not -path '*/node_modules/*' -not -path './.next/*'
    fi | grep -vE '(^|/)(tests?|e2e)/|\.spec\.[a-z]+$' | sort -u | while IFS= read -r file; do if [ -f "$file" ]; then echo "$file"; fi; done
  )"
  # git takes these paths from the top of the repository, wherever it runs.
  { printf '%s\n' "$files"; printf '%s\n' "$files" | sed "s|^|$prefix|" | git -C "$dir" hash-object --no-filters --stdin-paths; } | hash_of
}

# start NAME DIR CODE CMD...: in a session of its own, so `down` can stop the
# whole tree. CODE is a hash of the code it runs. What runs already on the same
# code and command is left alone, anything else is restarted.
start() {
  local name=$1 dir=$2 is
  is="$(printf '%s\n' "${@:2}" | hash_of)"
  shift 3
  if running "$name"; then
    if [ "$(cat "$RUN_DIR/$name.is" 2>/dev/null)" = "$is" ]; then
      say "$name runs already, on this code"
      return 0
    fi
    say "$name runs on other code or settings: restarting it"
    stop "$name"
  fi
  local launcher=(setsid)
  command -v setsid >/dev/null 2>&1 || launcher=(perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die')
  (cd "$dir" && exec "${launcher[@]}" "$@") >>"$LOG_DIR/$name.log" 2>&1 </dev/null &
  echo "$! $(started_at $!)" >"$RUN_DIR/$name.pid"
  echo "$is" >"$RUN_DIR/$name.is"
  say "$name started (pid $!, log $LOG_DIR/$name.log)"
}

stop() {
  local name=$1 pid="" limit=10 _
  # Its volumes close at once; its filer may then wait for them until it is killed.
  [ "$name" != objects ] || limit=2
  if ! running "$name"; then forget "$name"; return 0; fi
  pid="$(pid_of "$name")"
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 $((limit * 10))); do
    alive "$pid" || { forget "$name"; say "$name stopped"; return 0; }
    sleep 0.1
  done
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  forget "$name"
  say "$name killed after $limit s"
}

forget() { rm -f "${RUN_DIR:?}/${1:?}.pid" "${RUN_DIR:?}/${1:?}.is"; }

# wait_http NAME URL SECONDS: until the URL answers 2xx, or the process died.
wait_http() {
  local name=$1 url=$2 limit=$3 until=$((SECONDS + $3))
  while [ "$SECONDS" -lt "$until" ]; do
    if curl -fsS -o /dev/null --max-time 5 "$url" 2>/dev/null; then return 0; fi
    if [ -n "$(pid_of "$name")" ] && ! running "$name"; then
      tail -n 30 "$LOG_DIR/$name.log" >&2 || true
      die "$name exited while starting; its log is above ($LOG_DIR/$name.log)"
    fi
    sleep 0.2
  done
  tail -n 30 "$LOG_DIR/$name.log" >&2 || true
  die "$name did not answer $url within $limit s ($LOG_DIR/$name.log)"
}

#!/usr/bin/env bash
# beside.sh start NAME COMMAND...: runs it while the job's next steps go on.
# beside.sh wait NAME: waits for it, shows what it printed and exits as it did.
set -euo pipefail
action=${1:?start or wait} name=${2:?a name}
dir="${RUNNER_TEMP:?}/beside"
case "$action" in
  start)
    mkdir -p "$dir"
    rm -f "$dir/$name.code" "$dir/$name.pid"
    : >"$dir/$name.log"
    (
      set +e
      "${@:3}" >"$dir/$name.log" 2>&1
      echo "$?" >"$dir/$name.part"
      mv "$dir/$name.part" "$dir/$name.code"
    ) </dev/null >/dev/null 2>&1 &
    echo "$!" >"$dir/$name.pid"
    ;;
  wait)
    [ -f "$dir/$name.log" ] || { echo "::error::nothing called $name was started" >&2; exit 2; }
    pid="$(cat "$dir/$name.pid")"
    while [ ! -f "$dir/$name.code" ] && kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
    [ -f "$dir/$name.code" ] || { echo "it was killed" >>"$dir/$name.log"; echo 137 >"$dir/$name.code"; }
    echo "::group::$name"
    cat "$dir/$name.log"
    echo "::endgroup::"
    exit "$(cat "$dir/$name.code")"
    ;;
  *) echo "usage: $0 start NAME COMMAND... | wait NAME" >&2; exit 2 ;;
esac

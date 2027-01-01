#!/usr/bin/env bash
# runner-box.sh DIR PORT STORAGE: the code runner in DIR, answering on 127.0.0.1:PORT.
#
# Agent-written code runs in it. Its isolates have no network and no disk; on a
# cluster the pod around them has none either, and here pasta and bubblewrap
# give the same: no way out, not even to the ports of this machine, a read-only
# system without anybody's files, and an empty environment. Where they are
# missing (macOS) or not allowed, the isolates stand alone.
set -euo pipefail

dir=$1 port=$2 storage=$3
node="$(node -p process.execPath)"
settings=(HOST=127.0.0.1 PORT="$port" CODE_RUNNER_SLOTS="${CODE_RUNNER_SLOTS:-2}" PATH="$(dirname "$node"):/usr/bin:/bin")

system=(--ro-bind /usr /usr)
for top in /bin /lib /lib64; do
  if [ -L "$top" ]; then system+=(--symlink "$(readlink "$top")" "$top"); elif [ -d "$top" ]; then system+=(--ro-bind "$top" "$top"); fi
done
for certificates in /etc/ssl /etc/ca-certificates; do system+=(--ro-bind-try "$certificates" "$certificates"); done

network=(pasta --splice-only -f -u none -T none -U none)
disk=(bwrap --unshare-user --uid 1001 --gid 1001 --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup
  --die-with-parent --cap-drop ALL --clearenv "${system[@]}" --proc /proc --dev /dev
  --size $((64 << 20)) --tmpfs /tmp --size $((1 << 30)) --tmpfs /run/code-runner/do
  --ro-bind "$node" "$node" --ro-bind "$dir" "$dir" --chdir "$dir")

if ! refused="$("${network[@]}" -t none -- "${disk[@]}" /usr/bin/env true 2>&1)"; then
  echo "runner-box: not boxed in, only the isolates hold what runs here: $refused"
  cd "$dir" && exec env -i "${settings[@]}" CODE_RUNNER_STORAGE_DIR="$storage" "$node" bin/server.mjs
fi

exec "${network[@]}" -t "127.0.0.1/$port" -- "${disk[@]}" \
  /usr/bin/env "${settings[@]}" CODE_RUNNER_STORAGE_DIR=/run/code-runner/do "$node" bin/server.mjs

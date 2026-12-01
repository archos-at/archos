#!/usr/bin/env bash
# Wait for every workload that runs one of our images to finish rolling, all at
# once. Runs after `pulumi up` when ROLLOUT_AWAIT=after
# (src/platform/rollout-await.ts), where Pulumi did not wait for them.
#
# Usage: await-rollouts.sh <registry>   e.g. ghcr.io/archos-at   (stack selected)
# Reads the cluster's kubeconfig from the stack config. Exit 1 when any rollout
# did not finish within ROLLOUT_TIMEOUT (default 10m, Pulumi's own default).
set -euo pipefail

registry="${1:?registry}"
timeout="${ROLLOUT_TIMEOUT:-10m}"

KUBECONFIG="$(mktemp)"
export KUBECONFIG
trap 'rm -f "$KUBECONFIG"' EXIT
pulumi config get kubeconfig >"$KUBECONFIG"

mapfile -t workloads < <(
  kubectl get deployments,statefulsets,daemonsets --all-namespaces -o json \
    | jq -r --arg r "${registry}/" '
        .items[]
        | select([.spec.template.spec.containers[]?, .spec.template.spec.initContainers[]? | .image | startswith($r)] | any)
        | "\(.metadata.namespace) \(.kind | ascii_downcase)/\(.metadata.name)"'
)
[ "${#workloads[@]}" -gt 0 ] || { echo "::error::no workload runs an image from ${registry}"; exit 1; }

logs="$(mktemp -d)"
pids=()
for w in "${workloads[@]}"; do
  read -r ns name <<<"$w"
  kubectl -n "$ns" rollout status "$name" --timeout="$timeout" >"${logs}/${ns}_${name//\//_}.log" 2>&1 &
  pids+=("$!")
done

failed=0
for i in "${!pids[@]}"; do
  read -r ns name <<<"${workloads[$i]}"
  if wait "${pids[$i]}"; then
    echo "${ns}/${name}: rolled out"
  else
    failed=1
    echo "::error::${ns}/${name} did not roll out within ${timeout}:"
    cat "${logs}/${ns}_${name//\//_}.log"
    kubectl -n "$ns" get pods -o wide 2>&1 | grep -F "${name#*/}" || true
  fi
done
exit "$failed"

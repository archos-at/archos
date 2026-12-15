import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { scaledCpuRequest } from "../config/cpu-requests";
import { BOOTSTRAP_JOB_RESOURCES, JOB_DEFAULTS, volumeMoveJob } from "../constants";
import { commonLabels } from "../platform/namespaces";
import { onNodeGroup } from "../platform/scheduling";
import { hardenedJobSecurityContext } from "../platform/security";
import { quantityBytes } from "./pvc-grow";

export const VOLUME_MOVE = {
  kubectlImage: "alpine/k8s:1.35.10",
  copyImage: "debian:trixie-20261123-slim",
  claimAnnotation: "volume-move/claim",
  replacedAnnotation: "volume-move/replaced",
  deadlineSeconds: 3600,
} as const;

export const MOVE_SCRIPT = String.raw`set -euo pipefail
k() { kubectl -n "$NS" "$@"; }
bytes() { awk -v q="$1" 'BEGIN { n = q + 0; u = q; sub(/^[0-9.]+/, "", u)
  m["Ki"] = 2^10; m["Mi"] = 2^20; m["Gi"] = 2^30; m["Ti"] = 2^40; m["k"] = 1e3; m["M"] = 1e6; m["G"] = 1e9; m["T"] = 1e12; m[""] = 1
  if (!(u in m)) exit 1; printf "%.0f\n", n * m[u] }'; }
pvc_json() { jq -n --arg n "$1" --arg c "$CLASS" --arg s "$SIZE" --arg v "$2" --argjson l "$3" \
  '{apiVersion: "v1", kind: "PersistentVolumeClaim", metadata: {name: $n, labels: $l},
    spec: ({accessModes: ["ReadWriteOnce"], storageClassName: $c, resources: {requests: {storage: $s}}} + (if $v == "" then {} else {volumeName: $v} end))}'; }
annotated_pv() { kubectl get pv -o json | jq -r --arg a "$1" --arg v "$NS/$2" '.items[] | select(.metadata.annotations[$a] == $v) | .metadata.name'; }
bind() {
  kubectl patch pv "$2" --type json -p '[{"op": "remove", "path": "/spec/claimRef"}]' >/dev/null 2>&1 || true
  pvc_json "$1" "$2" "$3" | k create -f -
  k wait --for=jsonpath='{.status.phase}'=Bound "pvc/$1" --timeout=5m
  kubectl patch pv "$2" -p '{"spec": {"persistentVolumeReclaimPolicy": "Delete"}}'
  kubectl annotate pv "$2" "$CLAIM_ANNOTATION-"
}
present() {
  deleting=$(k get pvc "$1" -o jsonpath='{.metadata.deletionTimestamp}' 2>/dev/null) || return 1
  [ -z "$deleting" ]
}
scale_back() {
  for i in $(seq 0 $((REPLICAS - 1))); do
    present "$CLAIM-$STS-$i" && continue
    echo "$CLAIM-$STS-$i is missing: $STS stays at 0 replicas, so no peer starts on an empty volume. Its copy is the PV annotated $CLAIM_ANNOTATION=$NS/$CLAIM-$STS-$i, its old volume the PV annotated $REPLACED_ANNOTATION; docs/deployment/kubernetes.md#storage--what-it-is-and-isnt"
    return 1
  done
  k scale sts "$STS" --replicas="$REPLICAS"
}

for i in $(seq 0 $((REPLICAS - 1))); do
  pvc="$CLAIM-$STS-$i"
  present "$pvc" && continue
  k wait --for=delete "pvc/$pvc" --timeout=5m
  pv=$(annotated_pv "$CLAIM_ANNOTATION" "$pvc" | head -n 1)
  [ -n "$pv" ] && { echo "finishing the move of $pvc onto $pv"; bind "$pvc" "$pv" '{}'; }
done

moves=""
for i in $(seq 0 $((REPLICAS - 1))); do
  pvc="$CLAIM-$STS-$i"
  present "$pvc" || continue
  class=$(k get pvc "$pvc" -o jsonpath='{.spec.storageClassName}')
  size=$(k get pvc "$pvc" -o jsonpath='{.spec.resources.requests.storage}')
  if [ "$class" != "$CLASS" ] || [ "$(bytes "$size")" -gt "$WANT_BYTES" ]; then
    echo "$pvc: $class $size -> $CLASS $SIZE"
    moves="$moves $pvc"
  fi
done
if [ -z "$moves" ]; then
  echo "every $STS volume is on $CLASS at no more than $SIZE"
  k get sts "$STS" -o jsonpath='{.spec.replicas}' | grep -qx 0 && scale_back
  exit 0
fi

moved=0
finish() {
  status=$?
  for p in $moves; do k delete pod "move-$p" --ignore-not-found --wait=false >/dev/null 2>&1 || true; done
  if [ "$moved" = 0 ]; then
    for p in $moves; do k delete pvc "$p-next" --ignore-not-found --wait=false >/dev/null 2>&1 || true; done
  fi
  [ "$status" = 0 ] || scale_back || true
  exit "$status"
}
trap finish EXIT

k scale sts "$STS" --replicas=0
for i in $(seq 0 $((REPLICAS - 1))); do
  k wait --for=delete "pod/$STS-$i" --timeout=10m || true
  if k get pod "$STS-$i" >/dev/null 2>&1; then echo "$STS-$i did not stop"; exit 1; fi
done

for p in $moves; do
  k delete pod "move-$p" --ignore-not-found --timeout=5m
  k delete pvc "$p-next" --ignore-not-found --timeout=5m
  for stale in $(annotated_pv "$CLAIM_ANNOTATION" "$p"); do
    echo "discarding $stale, a copy of $p an earlier run never swapped in"
    kubectl patch pv "$stale" -p "$(jq -nc --arg a "$CLAIM_ANNOTATION" '{metadata: {annotations: {($a): null}}, spec: {persistentVolumeReclaimPolicy: "Delete"}}')"
  done
  kubectl patch pv "$(k get pvc "$p" -o jsonpath='{.spec.volumeName}')" -p '{"spec": {"persistentVolumeReclaimPolicy": "Retain"}}'
  pvc_json "$p-next" "" '{}' | k apply -f -
  jq -n --arg n "move-$p" --arg img "$COPY_IMAGE" --arg from "$p" --arg to "$p-next" --arg sts "$STS" --arg cmd "$COPY_SCRIPT" \
    --argjson sel "$NODE_SELECTOR" \
    '{apiVersion: "v1", kind: "Pod", metadata: {name: $n, labels: {"volume-move/of": $sts}},
      spec: {restartPolicy: "Never", nodeSelector: $sel,
        containers: [{name: "copy", image: $img, command: ["sh", "-c", $cmd],
          volumeMounts: [{name: "from", mountPath: "/from", readOnly: true}, {name: "to", mountPath: "/to"}],
          resources: {requests: {cpu: "100m", memory: "128Mi"}, limits: {memory: "512Mi"}}}],
        volumes: [{name: "from", persistentVolumeClaim: {claimName: $from, readOnly: true}}, {name: "to", persistentVolumeClaim: {claimName: $to}}]}}' | k apply -f -
done

for p in $moves; do
  until phase=$(k get pod "move-$p" -o jsonpath='{.status.phase}') && { [ "$phase" = Succeeded ] || [ "$phase" = Failed ]; }; do sleep 5; done
  k logs "move-$p" || true
  [ "$phase" = Succeeded ] || { echo "the copy of $p failed; $p is untouched"; exit 1; }
done

for p in $moves; do k delete pod "move-$p" --timeout=5m; done
moved=1
for p in $moves; do
  labels=$(k get pvc "$p" -o json | jq -c '.metadata.labels // {}')
  old=$(k get pvc "$p" -o jsonpath='{.spec.volumeName}')
  new=$(k get pvc "$p-next" -o jsonpath='{.spec.volumeName}')
  kubectl patch pv "$new" -p '{"spec": {"persistentVolumeReclaimPolicy": "Retain"}}'
  kubectl annotate --overwrite pv "$new" "$CLAIM_ANNOTATION=$NS/$p"
  kubectl annotate --overwrite pv "$old" "$REPLACED_ANNOTATION=$NS/$p"
  k delete pvc "$p-next" --timeout=5m
  k delete pvc "$p" --timeout=5m
  bind "$p" "$new" "$labels"
done

trap - EXIT
scale_back
k rollout status "sts/$STS" --timeout=20m
for p in $moves; do
  for pv in $(annotated_pv "$REPLACED_ANNOTATION" "$p"); do
    kubectl patch pv "$pv" -p '{"spec": {"persistentVolumeReclaimPolicy": "Delete"}}'
    echo "released the old volume $pv of $p"
  done
done
echo "moved$moves to $CLASS at $SIZE"
`;

export const COPY_SCRIPT = String.raw`set -eu
cp -a --sparse=always /from/. /to/
sync
count() { find "$1" -mindepth 1 ! -path "$1/lost+found" ! -path "$1/lost+found/*" | wc -l; }
test "$(count /from)" = "$(count /to)"
du -sh /from /to
`;

export function moveVolumesToConfigured(
  cfg: DeployConfig,
  provider: k8s.Provider,
  args: {
    namespace: pulumi.Input<string>;
    statefulSet: k8s.apps.v1.StatefulSet;
    name: string;
    replicas: number;
    size: string;
    claim?: string;
  },
): k8s.batch.v1.Job {
  const name = volumeMoveJob(args.name);
  const labels = commonLabels(name);
  const { namespace } = args;
  const account = new k8s.core.v1.ServiceAccount(name, { metadata: { name, namespace, labels } }, { provider });
  const role = new k8s.rbac.v1.Role(
    name,
    {
      metadata: { name, namespace, labels },
      rules: [
        { apiGroups: [""], resources: ["persistentvolumeclaims", "pods"], verbs: ["get", "list", "watch", "create", "patch", "delete"] },
        { apiGroups: [""], resources: ["pods/log"], verbs: ["get"] },
        { apiGroups: ["apps"], resources: ["statefulsets"], verbs: ["get", "list", "watch"] },
        { apiGroups: ["apps"], resources: ["statefulsets/scale"], verbs: ["get", "patch", "update"] },
      ],
    },
    { provider },
  );
  const binding = new k8s.rbac.v1.RoleBinding(
    name,
    {
      metadata: { name, namespace, labels },
      roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "Role", name },
      subjects: [{ kind: "ServiceAccount", name, namespace }],
    },
    { provider, dependsOn: [role, account] },
  );
  const volumes = new k8s.rbac.v1.ClusterRole(
    name,
    { metadata: { labels }, rules: [{ apiGroups: [""], resources: ["persistentvolumes"], verbs: ["get", "list", "patch"] }] },
    { provider },
  );
  const volumesBinding = new k8s.rbac.v1.ClusterRoleBinding(
    name,
    {
      metadata: { labels },
      roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: volumes.metadata.name },
      subjects: [{ kind: "ServiceAccount", name, namespace }],
    },
    { provider, dependsOn: [volumes, account] },
  );
  const env = {
    NS: namespace,
    STS: args.name,
    CLAIM: args.claim ?? "data",
    CLASS: cfg.storage.className,
    SIZE: args.size,
    WANT_BYTES: String(quantityBytes(args.size)),
    REPLICAS: String(args.replicas),
    COPY_IMAGE: VOLUME_MOVE.copyImage,
    COPY_SCRIPT,
    NODE_SELECTOR: JSON.stringify(onNodeGroup(cfg.nodeGroups.data).nodeSelector ?? {}),
    CLAIM_ANNOTATION: VOLUME_MOVE.claimAnnotation,
    REPLACED_ANNOTATION: VOLUME_MOVE.replacedAnnotation,
  };
  return new k8s.batch.v1.Job(
    name,
    {
      metadata: { namespace, labels },
      spec: {
        backoffLimit: 0,
        activeDeadlineSeconds: VOLUME_MOVE.deadlineSeconds,
        ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
        template: {
          metadata: { labels },
          spec: {
            serviceAccountName: name,
            restartPolicy: "Never",
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name: "move",
                image: VOLUME_MOVE.kubectlImage,
                securityContext: hardenedJobSecurityContext(),
                resources: scaledCpuRequest(BOOTSTRAP_JOB_RESOURCES),
                command: ["/bin/bash", "-c"],
                args: [MOVE_SCRIPT],
                env: Object.entries(env).map(([key, value]) => ({ name: key, value })),
              },
            ],
          },
        },
      },
    },
    {
      provider,
      dependsOn: [args.statefulSet, account, binding, volumesBinding],
      replaceOnChanges: ["spec"],
      deleteBeforeReplace: true,
      customTimeouts: { create: "65m", update: "65m" },
    },
  );
}

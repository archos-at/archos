import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { scaledCpuRequest } from "../config/cpu-requests";
import { BOOTSTRAP_JOB_RESOURCES, JOB_DEFAULTS, UID, volumeMoveJob } from "../constants";
import { commonLabels } from "../platform/namespaces";
import { onNodeGroup } from "../platform/scheduling";
import { hardenedJobSecurityContext } from "../platform/security";
import { quantityBytes } from "../config/quantity";

export const VOLUME_MOVE = {
  kubectlImage: "alpine/k8s:1.35.10",
  copyImage: "debian:trixie-20261123-slim",
  claimAnnotation: "volume-move/claim",
  replacedAnnotation: "volume-move/replaced",
  ofAnnotation: "volume-move/of",
  metaAnnotation: "volume-move/metadata",
  deadlineSeconds: 3600,
} as const;

export const MOVE_SCRIPT = String.raw`set -euo pipefail
k() { kubectl -n "$NS" "$@"; }
bytes() { awk -v q="$1" 'BEGIN { n = q + 0; u = q; sub(/^[0-9.]+/, "", u)
  m["Ki"] = 2^10; m["Mi"] = 2^20; m["Gi"] = 2^30; m["Ti"] = 2^40; m["k"] = 1e3; m["M"] = 1e6; m["G"] = 1e9; m["T"] = 1e12; m[""] = 1
  if (!(u in m)) exit 1; printf "%.0f\n", n * m[u] }'; }
pvc_json() { jq -n --arg n "$1" --arg c "$CLASS" --arg s "$2" --arg v "$3" --argjson m "$4" \
  '{apiVersion: "v1", kind: "PersistentVolumeClaim", metadata: ({name: $n} + $m),
    spec: ({accessModes: ["ReadWriteOnce"], storageClassName: $c, resources: {requests: {storage: $s}}} + (if $v == "" then {} else {volumeName: $v} end))}'; }
claim_meta() { k get pvc "$1" -o json | jq -c '{labels: (.metadata.labels // {}),
  annotations: ((.metadata.annotations // {}) | with_entries(select(.key | test("kubernetes\\.io/") | not))),
  ownerReferences: (.metadata.ownerReferences // [])}'; }
pv_annotations() { jq -nc --arg c "$CLAIM_ANNOTATION" --arg o "$OF_ANNOTATION" --arg m "$META_ANNOTATION" --arg cv "$1" --arg ov "$2" --arg mv "$3" --arg r "$4" \
  '{metadata: {annotations: {($c): (if $cv == "" then null else $cv end), ($o): (if $ov == "" then null else $ov end), ($m): (if $mv == "" then null else $mv end)}},
    spec: {persistentVolumeReclaimPolicy: $r}}'; }
annotated_pv() { kubectl get pv -o json | jq -r --arg a "$1" --arg v "$NS/$2" '.items[] | select(.metadata.annotations[$a] == $v) | .metadata.name'; }
bind() {
  meta=$(kubectl get pv "$2" -o json | jq -c --arg a "$META_ANNOTATION" '.metadata.annotations[$a] // "{}" | fromjson')
  size=$(kubectl get pv "$2" -o jsonpath='{.spec.capacity.storage}')
  kubectl patch pv "$2" --type json -p '[{"op": "remove", "path": "/spec/claimRef"}]' >/dev/null 2>&1 || true
  pvc_json "$1" "$size" "$2" "$meta" | k create -f -
  k wait --for=jsonpath='{.status.phase}'=Bound "pvc/$1" --timeout=5m
  kubectl patch pv "$2" -p "$(pv_annotations "" "" "" Delete)"
}
present() {
  deleting=$(k get pvc "$1" -o jsonpath='{.metadata.deletionTimestamp}' 2>/dev/null) || return 1
  [ -z "$deleting" ]
}
claims() {
  if [ -n "$SELECTOR" ]; then
    { k get pvc -l "$SELECTOR" -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}'
      kubectl get pv -o json | jq -r --arg o "$OF_ANNOTATION" --arg v "$NS/$WORKLOAD" --arg c "$CLAIM_ANNOTATION" \
        '.items[] | select(.metadata.annotations[$o] == $v) | .metadata.annotations[$c] // empty | sub("^[^/]*/"; "")'
    } | sort -u
  else
    for i in $(seq 0 $((REPLICAS - 1))); do echo "$CLAIM-$STS-$i"; done
  fi
}
target_size() {
  size=$(k get pvc "$1" -o jsonpath='{.spec.resources.requests.storage}')
  if [ "$SHRINK" = true ] || [ "$(bytes "$size")" -le "$WANT_BYTES" ]; then echo "$SIZE"; else echo "$size"; fi
}
gone() {
  for _ in $(seq 1 120); do [ -z "$(k get pods -l "$1" -o name)" ] && return 0; sleep 5; done
  echo "the pods $1 did not stop"; return 1
}
scale_to_zero() {
  k scale sts "$STS" --replicas=0
  for i in $(seq 0 $((REPLICAS - 1))); do
    k wait --for=delete "pod/$STS-$i" --timeout=10m || true
    if k get pod "$STS-$i" >/dev/null 2>&1; then echo "$STS-$i did not stop"; return 1; fi
  done
}
stop() {
  case "$KIND" in
    cnpg) k patch "$RESOURCE" "$WORKLOAD" --type merge -p '{"metadata": {"annotations": {"cnpg.io/hibernation": "on"}}}'; gone "$PODS" ;;
    rabbitmq) k patch "$RESOURCE" "$WORKLOAD" --type merge -p '{"metadata": {"labels": {"rabbitmq.com/pauseReconciliation": "true"}}}'; scale_to_zero ;;
    *) scale_to_zero ;;
  esac
}
stopped() {
  case "$KIND" in
    cnpg) [ "$(k get "$RESOURCE" "$WORKLOAD" -o json | jq -r '.metadata.annotations["cnpg.io/hibernation"] // ""')" = on ] ;;
    rabbitmq) true ;;
    *) k get sts "$STS" -o jsonpath='{.spec.replicas}' | grep -qx 0 ;;
  esac
}
start() {
  for p in $(claims); do
    present "$p" && continue
    echo "$p is missing: $WORKLOAD stays stopped, so nothing starts on an empty volume. Its copy is the PV annotated $CLAIM_ANNOTATION=$NS/$p, its old volume the PV annotated $REPLACED_ANNOTATION; docs/deployment/kubernetes.md#storage--what-it-is-and-isnt"
    return 1
  done
  case "$KIND" in
    cnpg) k patch "$RESOURCE" "$WORKLOAD" --type merge -p '{"metadata": {"annotations": {"cnpg.io/hibernation": null}}}' ;;
    rabbitmq)
      template=$(k get sts "$STS" -o jsonpath='{.spec.volumeClaimTemplates[0].spec.storageClassName}' 2>/dev/null) || template=""
      [ "$template" = "$CLASS" ] || k delete sts "$STS" --cascade=orphan --ignore-not-found --timeout=5m
      k patch "$RESOURCE" "$WORKLOAD" --type merge -p '{"metadata": {"labels": {"rabbitmq.com/pauseReconciliation": null}}}' ;;
    *) k scale sts "$STS" --replicas="$REPLICAS" ;;
  esac
}
cnpg_ready() {
  want=$(k get "$RESOURCE" "$WORKLOAD" -o jsonpath='{.spec.instances}')
  have=$(k get pods -l "$PODS" -o json | jq '[.items[] | select(any(.status.conditions[]?; .type == "Ready" and .status == "True"))] | length')
  [ "$have" = "$want" ]
}
ready() {
  case "$KIND" in
    cnpg) until cnpg_ready; do sleep 10; done ;;
    rabbitmq) until k get sts "$STS" >/dev/null 2>&1; do sleep 5; done; k rollout status "sts/$STS" --timeout=20m ;;
    *) k rollout status "sts/$STS" --timeout=20m ;;
  esac
}

for pvc in $(claims); do
  present "$pvc" && continue
  k wait --for=delete "pvc/$pvc" --timeout=5m
  pv=$(annotated_pv "$CLAIM_ANNOTATION" "$pvc" | head -n 1)
  [ -n "$pv" ] && { echo "finishing the move of $pvc onto $pv"; bind "$pvc" "$pv"; }
done

moves=""
for pvc in $(claims); do
  present "$pvc" || continue
  class=$(k get pvc "$pvc" -o jsonpath='{.spec.storageClassName}')
  size=$(k get pvc "$pvc" -o jsonpath='{.spec.resources.requests.storage}')
  if [ "$class" != "$CLASS" ] || { [ "$SHRINK" = true ] && [ "$(bytes "$size")" -gt "$WANT_BYTES" ]; }; then
    echo "$pvc: $class $size -> $CLASS $(target_size "$pvc")"
    moves="$moves $pvc"
  fi
done
if [ -z "$moves" ]; then
  echo "every $WORKLOAD volume is on $CLASS at no more than $SIZE"
  if stopped; then start; ready; fi
  exit 0
fi

moved=0
finish() {
  status=$?
  for p in $moves; do k delete pod "move-$p" --ignore-not-found --wait=false >/dev/null 2>&1 || true; done
  if [ "$moved" = 0 ]; then
    for p in $moves; do k delete pvc "$p-next" --ignore-not-found --wait=false >/dev/null 2>&1 || true; done
  fi
  [ "$status" = 0 ] || start || true
  exit "$status"
}
trap finish EXIT

stop

for p in $moves; do
  k delete pod "move-$p" --ignore-not-found --timeout=5m
  k delete pvc "$p-next" --ignore-not-found --timeout=5m
  for stale in $(annotated_pv "$CLAIM_ANNOTATION" "$p"); do
    echo "discarding $stale, a copy of $p an earlier run never swapped in"
    kubectl patch pv "$stale" -p "$(pv_annotations "" "" "" Delete)"
  done
  kubectl patch pv "$(k get pvc "$p" -o jsonpath='{.spec.volumeName}')" -p '{"spec": {"persistentVolumeReclaimPolicy": "Retain"}}'
  pvc_json "$p-next" "$(target_size "$p")" "" '{}' | k apply -f -
  jq -n --arg n "move-$p" --arg img "$COPY_IMAGE" --arg from "$p" --arg to "$p-next" --arg of "$WORKLOAD" --arg cmd "$COPY_SCRIPT" \
    --argjson sel "$NODE_SELECTOR" --argjson pod "$COPY_POD_SECURITY" --argjson ctr "$COPY_CONTAINER_SECURITY" \
    '{apiVersion: "v1", kind: "Pod", metadata: {name: $n, labels: {"volume-move/of": $of}},
      spec: {restartPolicy: "Never", nodeSelector: $sel, securityContext: $pod,
        containers: [{name: "copy", image: $img, command: ["sh", "-c", $cmd], securityContext: $ctr,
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
  meta=$(claim_meta "$p")
  old=$(k get pvc "$p" -o jsonpath='{.spec.volumeName}')
  new=$(k get pvc "$p-next" -o jsonpath='{.spec.volumeName}')
  kubectl patch pv "$new" -p "$(pv_annotations "$NS/$p" "$NS/$WORKLOAD" "$meta" Retain)"
  kubectl annotate --overwrite pv "$old" "$REPLACED_ANNOTATION=$NS/$p"
  k delete pvc "$p-next" --timeout=5m
  k delete pvc "$p" --timeout=5m
  bind "$p" "$new"
done

trap - EXIT
start
ready
for p in $moves; do
  for pv in $(annotated_pv "$REPLACED_ANNOTATION" "$p"); do
    kubectl patch pv "$pv" -p '{"spec": {"persistentVolumeReclaimPolicy": "Delete"}}'
    echo "released the old volume $pv of $p"
  done
done
echo "moved$moves to $CLASS"
`;

export const COPY_SCRIPT = String.raw`set -eu
find /from -mindepth 1 -maxdepth 1 ! -name lost+found -exec cp -a --sparse=always {} /to/ \;
sync
count() { find "$1" -mindepth 1 -path "$1/lost+found" -prune -o -print | wc -l; }
test "$(count /from)" = "$(count /to)"
du -sh --exclude=lost+found /from /to
`;

export type MovedStore = "statefulset" | "cnpg" | "rabbitmq";

export function storeEnv(kind: MovedStore, name: string, claim: string | undefined) {
  if (kind === "cnpg") {
    return {
      STS: "",
      CLAIM: "",
      SELECTOR: `cnpg.io/cluster=${name}`,
      PODS: `cnpg.io/cluster=${name},cnpg.io/instanceName`,
      RESOURCE: "clusters.postgresql.cnpg.io",
      SHRINK: "false",
      COPY_POD_SECURITY: JSON.stringify({
        runAsNonRoot: true,
        runAsUser: UID.postgres,
        runAsGroup: UID.postgres,
        fsGroup: UID.postgres,
        fsGroupChangePolicy: "OnRootMismatch",
        seccompProfile: { type: "RuntimeDefault" },
      }),
      COPY_CONTAINER_SECURITY: JSON.stringify(hardenedJobSecurityContext()),
    };
  }
  const sts = kind === "rabbitmq" ? `${name}-server` : name;
  return {
    STS: sts,
    CLAIM: claim ?? (kind === "rabbitmq" ? "persistence" : "data"),
    SELECTOR: "",
    PODS: "",
    RESOURCE: kind === "rabbitmq" ? "rabbitmqclusters.rabbitmq.com" : "",
    SHRINK: String(kind === "statefulset"),
    COPY_POD_SECURITY: "{}",
    COPY_CONTAINER_SECURITY: "{}",
  };
}

const STORE_RULES: Record<MovedStore, k8s.types.input.rbac.v1.PolicyRule[]> = {
  statefulset: [],
  cnpg: [{ apiGroups: ["postgresql.cnpg.io"], resources: ["clusters"], verbs: ["get", "list", "watch", "patch"] }],
  rabbitmq: [
    { apiGroups: ["rabbitmq.com"], resources: ["rabbitmqclusters"], verbs: ["get", "list", "watch", "patch"] },
    { apiGroups: ["apps"], resources: ["statefulsets"], verbs: ["delete"] },
  ],
};

export function moveVolumesToConfigured(
  cfg: DeployConfig,
  provider: k8s.Provider,
  args: {
    namespace: pulumi.Input<string>;
    workload: pulumi.Resource;
    name: string;
    replicas: number;
    size: string;
    claim?: string;
    kind?: MovedStore;
  },
): k8s.batch.v1.Job {
  const kind = args.kind ?? "statefulset";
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
        ...STORE_RULES[kind],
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
    HOME: "/tmp",
    NS: namespace,
    KIND: kind,
    WORKLOAD: args.name,
    ...storeEnv(kind, args.name, args.claim),
    CLASS: cfg.storage.className,
    SIZE: args.size,
    WANT_BYTES: String(quantityBytes(args.size)),
    REPLICAS: String(args.replicas),
    COPY_IMAGE: VOLUME_MOVE.copyImage,
    COPY_SCRIPT,
    NODE_SELECTOR: JSON.stringify(onNodeGroup(cfg.nodeGroups.data).nodeSelector ?? {}),
    CLAIM_ANNOTATION: VOLUME_MOVE.claimAnnotation,
    OF_ANNOTATION: VOLUME_MOVE.ofAnnotation,
    META_ANNOTATION: VOLUME_MOVE.metaAnnotation,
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
            securityContext: { runAsNonRoot: true, runAsUser: UID.nobody, runAsGroup: UID.nobody, seccompProfile: { type: "RuntimeDefault" } },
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
      dependsOn: [args.workload, account, binding, volumesBinding],
      replaceOnChanges: ["spec"],
      deleteBeforeReplace: true,
      customTimeouts: { create: "65m", update: "65m" },
    },
  );
}

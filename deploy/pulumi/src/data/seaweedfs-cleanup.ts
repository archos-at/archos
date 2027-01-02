import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type { DeployConfig } from "../config";
import { scaledCpuRequest } from "../config/cpu-requests";
import { pullPolicyFor } from "../config/images";
import { APP_DEFAULTS, BOOTSTRAP_JOB_RESOURCES, JOB_DEFAULTS, LANGFUSE } from "../constants";
import { commonLabels } from "../platform/namespaces";
import { onNodeGroup } from "../platform/scheduling";
import { hardenedJobSecurityContext } from "../platform/security";

export const FILE_STORE_CLEANUP = {
  name: "file-store-cleanup",
  schedule: "15 3 * * *",
  abandonedUploadAge: "24h",
  /** Deleting days of small files back to back ran dev's store out of its 1 GiB of memory on 2027-01-02. */
  pauseSeconds: 15,
  rawFiles: `/buckets/${LANGFUSE.bucket}/${LANGFUSE.eventPrefix.replace(/\/$/, "")}`,
} as const;

export function fileStoreCleanupScript(): string {
  return String.raw`set -eu
# weed shell answers 0 whatever its command did; a failed one prints "error:".
store() {
  said=$(timeout 1800 weed shell -master="$MASTER" 2>&1) || { echo "$said"; return 1; }
  if echo "$said" | grep -E '(^|> *)error:|failed cleanup uploads'; then return 1; fi
}
entries() {
  last=""
  while :; do
    page=$(wget -qO- --header 'Accept: application/json' "http://$FILER$1/?limit=10000&lastFileName=$last") || return 1
    rows=$(printf '%s' "$page" | { grep -oE '"(FullPath|Mtime)": *"[^"]*"' || true; } | cut -d'"' -f4 | paste -d' ' - -)
    [ -n "$rows" ] || return 0
    printf '%s\n' "$rows"
    last=$(printf '%s\n' "$rows" | tail -n 1 | cut -d' ' -f1 | sed 's#.*/##')
    printf '%s' "$page" | grep -qE '"ShouldDisplayLoadMore": *true' || return 0
  done
}
children() { rows=$(entries "$1") || return 1; printf '%s\n' "$rows" | cut -d' ' -f1; }
expired_days() {
  level="$RAW_FILES/otel"
  for _ in project year month day; do
    next=""
    for parent in $level; do
      found=$(children "$parent") || return 1
      next="$next $found"
    done
    level=$next
  done
  for day in $level; do
    stamp=$(echo "$day" | sed -nE 's#.*/([0-9]{4})/([0-9]{2})/([0-9]{2})$#\1\2\3#p')
    if [ -n "$stamp" ] && [ "$stamp" -lt "$CUTOFF" ]; then echo "$day"; fi
  done
}
expired_entities() {
  tops=$(children "$RAW_FILES") || return 1
  for top in $tops; do
    [ "$top" != "$RAW_FILES/otel" ] || continue
    kinds=$(children "$top") || return 1
    for kind in $kinds; do
      rows=$(entries "$kind") || return 1
      printf '%s\n' "$rows" | awk -v cutoff="$CUTOFF" -v root="$kind/" \
        'NF == 2 && index($1, root) == 1 && $1 !~ /\.\./ { d = substr($2, 1, 10); gsub("-", "", d); if (d < cutoff) print $1 }'
    done
  done
}
remove() {
  xargs -r -n "$1" echo 'fs.rm -rf' | while read -r command; do
    echo "$command" | store || exit 1
    echo "$command" | cut -c1-200
    sleep "$PAUSE_SECONDS"
  done
}
CUTOFF=$(date -u -d "@$(( $(date +%s) - RETENTION_DAYS * 86400 ))" +%Y%m%d)
uploads=cleared
echo "s3.clean.uploads -timeAgo $UPLOAD_AGE" | store || uploads=failed
if ! answer=$(wget -O /dev/null --header 'Accept: application/json' "http://$FILER$RAW_FILES/otel/?limit=1" 2>&1); then
  case "$answer" in
    *" 404 "*) echo "no raw files yet"; [ "$uploads" = cleared ]; exit ;;
    *) echo "FAILED: $answer"; exit 1 ;;
  esac
fi
days=$(expired_days)
echo "$days" | remove 1
entities=$(expired_entities)
echo "$entities" | remove 100
days=$(expired_days)
entities=$(expired_entities)
if [ -n "$days$entities" ]; then echo "FAILED: still there: $days $entities" | cut -c1-500; exit 1; fi
if [ "$uploads" = failed ]; then echo "FAILED: abandoned uploads are still there"; exit 1; fi`;
}

export function installFileStoreCleanup(
  cfg: DeployConfig,
  provider: k8s.Provider,
  namespace: pulumi.Input<string>,
  addresses: { master: string; filer: string },
  dependsOn: pulumi.Resource[],
): k8s.batch.v1.CronJob {
  const { name } = FILE_STORE_CLEANUP;
  const labels = commonLabels(name);
  return new k8s.batch.v1.CronJob(
    name,
    {
      metadata: { name, namespace, labels },
      spec: {
        schedule: FILE_STORE_CLEANUP.schedule,
        concurrencyPolicy: "Forbid",
        successfulJobsHistoryLimit: 3,
        failedJobsHistoryLimit: 3,
        jobTemplate: {
          spec: {
            backoffLimit: 2,
            activeDeadlineSeconds: 2 * 3600,
            ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
            template: {
              metadata: { labels },
              spec: {
                enableServiceLinks: false,
                restartPolicy: "OnFailure",
                ...onNodeGroup(cfg.nodeGroups.app),
                containers: [
                  {
                    name,
                    image: cfg.seaweedfs.image,
                    imagePullPolicy: pullPolicyFor(cfg.seaweedfs.image),
                    securityContext: hardenedJobSecurityContext(),
                    resources: scaledCpuRequest(BOOTSTRAP_JOB_RESOURCES),
                    command: ["/bin/sh", "-c", fileStoreCleanupScript()],
                    env: [
                      { name: "MASTER", value: addresses.master },
                      { name: "FILER", value: addresses.filer },
                      { name: "RAW_FILES", value: FILE_STORE_CLEANUP.rawFiles },
                      { name: "RETENTION_DAYS", value: String(APP_DEFAULTS.langfuseTraceRetentionDays) },
                      { name: "PAUSE_SECONDS", value: String(FILE_STORE_CLEANUP.pauseSeconds) },
                      { name: "UPLOAD_AGE", value: FILE_STORE_CLEANUP.abandonedUploadAge },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    },
    { provider, dependsOn },
  );
}

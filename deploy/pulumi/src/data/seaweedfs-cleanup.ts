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
  rawTraceRoot: `/buckets/${LANGFUSE.bucket}/${LANGFUSE.eventPrefix}otel`,
} as const;

export function fileStoreCleanupScript(): string {
  return String.raw`set -eu
store() { timeout 1800 weed shell -master="$MASTER" 2>&1; }
children() {
  page=$(wget -qO- --header 'Accept: application/json' "http://$FILER$1/?limit=10000") || return 1
  printf '%s' "$page" | { grep -oE '"FullPath": *"[^"]*"' || true; } | cut -d'"' -f4
}
expired_days() {
  projects=$(children "$RAW_TRACES")
  for project in $projects; do
    years=$(children "$project")
    for year in $years; do
      months=$(children "$year")
      for month in $months; do
        days=$(children "$month")
        for day in $days; do
          stamp=$(echo "$day" | sed -nE 's#.*/([0-9]{4})/([0-9]{2})/([0-9]{2})$#\1\2\3#p')
          if [ -n "$stamp" ] && [ "$stamp" -lt "$CUTOFF" ]; then echo "$day"; fi
        done
      done
    done
  done
}
CUTOFF=$(date -u -d "@$(( $(date +%s) - RETENTION_DAYS * 86400 ))" +%Y%m%d)
echo "s3.clean.uploads -timeAgo $UPLOAD_AGE" | store
if ! wget -q -O /dev/null --header 'Accept: application/json' "http://$FILER$RAW_TRACES/?limit=1"; then
  echo "no raw traces under $RAW_TRACES"
  exit 0
fi
old=$(expired_days)
for day in $old; do
  echo "fs.rm -rf $day" | store
  echo "deleted $day"
  sleep "$PAUSE_SECONDS"
done
left=$(expired_days)
if [ -n "$left" ]; then echo "FAILED: still there: $left"; exit 1; fi`;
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
                      { name: "RAW_TRACES", value: FILE_STORE_CLEANUP.rawTraceRoot },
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

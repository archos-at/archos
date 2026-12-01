import * as k8s from "@pulumi/kubernetes";
import { onNodeGroup } from "../platform/scheduling";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from '../config'
import { appPullPolicy, frontendImage } from '../config/images'
import { commonLabels } from "../platform/namespaces";
import { hardenedContainerSecurityContext } from "../platform/security";
import { JOB_DEFAULTS, LIGHT_WORKER_RESOURCES, UID } from "../constants";
import { AppSecrets, AppWiring } from "./config";
import { migrationEnv } from "./job-env";
import { logicalName } from "../names";
import { scaledCpuRequest } from "../config/cpu-requests";

/**
 * With `migrationsRevision` set the Job is named for that tree and ignores its
 * spec, so it runs once per set of migrations, not once per frontend image.
 * Without it (prod) it runs again whenever the frontend image moves.
 */
export function migrateJobName(cfg: DeployConfig): string {
  const base = logicalName("grid-app-migrate");
  const rev = cfg.images.migrationsRevision;
  return rev === undefined ? base : `${base}-${rev.slice(0, 10)}`;
}

export function runMigrations(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): k8s.batch.v1.Job {
  const keyed = cfg.images.migrationsRevision !== undefined;
  return new k8s.batch.v1.Job(
    migrateJobName(cfg),
    {
      metadata: {
        namespace: w.namespace,
        // prod 2026-11-14 (knowledge-carry-job.ts): foreground deletion of the replaced Job met "already exists".
        ...(keyed ? { annotations: { "pulumi.com/deletionPropagationPolicy": "background" } } : {}),
      },
      spec: {
        backoffLimit: JOB_DEFAULTS.backoffLimit,
        ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
        template: {
          metadata: { labels: commonLabels(logicalName("grid-app-migrate")) },
          spec: {
            enableServiceLinks: false, // see platform/security.ts — service-link env collisions
            imagePullSecrets: w.imagePullSecrets,
            restartPolicy: "OnFailure",
            securityContext: { runAsNonRoot: true, runAsUser: UID.frontend, runAsGroup: UID.frontend },
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name: "migrate",
                image: frontendImage(cfg),
                imagePullPolicy: appPullPolicy(cfg, frontendImage(cfg)),
                securityContext: hardenedContainerSecurityContext(),
                command: ["node", "node_modules/drizzle-kit/bin.cjs", "migrate"],
                env: migrationEnv(),
                resources: scaledCpuRequest(LIGHT_WORKER_RESOURCES),
              },
            ],
          },
        },
      },
    },
    {
      provider: w.provider,
      dependsOn: [secrets.secret, ...dependsOn],
      ...(keyed ? { ignoreChanges: ["spec"] } : {}),
    },
  );
}

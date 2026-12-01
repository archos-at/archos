import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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

const WORKSPACE = resolve(__dirname, "../../../../apps/workspace");
export const MIGRATIONS_DIR = resolve(WORKSPACE, "migrations");
const DRIZZLE_CONFIG = resolve(WORKSPACE, "drizzle.config.ts");

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]))
    .sort();
}

/** What `drizzle-kit migrate` applies: every migration file and the config naming them. */
export function migrationsDigest(dir = MIGRATIONS_DIR, config = DRIZZLE_CONFIG): string {
  const hash = createHash("sha256");
  const root = dirname(dir);
  for (const file of [...filesUnder(dir), config]) hash.update(relative(root, file)).update(readFileSync(file));
  return hash.digest("hex").slice(0, 10);
}

/** Named for the migrations it applies: it runs when they change, not on every frontend image. */
export function migrateJobName(): string {
  return `${logicalName("grid-app-migrate")}-${migrationsDigest()}`;
}

export function runMigrations(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): k8s.batch.v1.Job {
  return new k8s.batch.v1.Job(
    migrateJobName(),
    {
      metadata: {
        namespace: w.namespace,
        // prod 2026-11-14 (knowledge-carry-job.ts): foreground deletion of the replaced Job met "already exists".
        annotations: { "pulumi.com/deletionPropagationPolicy": "background" },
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
      ignoreChanges: ["spec"],
    },
  );
}

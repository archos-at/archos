import { createHash } from "node:crypto";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { scaledCpuRequest } from "../config/cpu-requests";
import { BOOTSTRAP_JOB_RESOURCES, JOB_DEFAULTS, KEDA_SCALER_ROLE } from "../constants";
import { FILES_DB } from "../data/postgres";
import { commonLabels } from "../platform/namespaces";
import { surgeRollout } from "../platform/rollout";
import { installPdb, onNodeGroup } from "../platform/scheduling";
import { hardenedJobSecurityContext } from "../platform/security";
import { type AppSecrets, type AppWiring, sref } from "./config";
import { FILES_ROLLOUT, type Files, filesMigrateJobName, filesPodTemplate } from "./files";
import { installQueueScaledObject, installTriggerAuth } from "./keda-scaling";

export const FILES_BULK = {
  name: "files-bulk",
  minReplicas: 0,
  backlogAuth: "files-bulk-backlog-auth",
  scalerSecret: "files-keda-scaler", // pragma: allowlist secret (a Secret's name)
  scalerDsnKey: "KEDA_FILES_DB_URL",
} as const;

export const FILES_BACKLOG_COLUMNS = ["bulk", "gone", "failed", "held", "done", "asked", "due", "lease_until"] as const;

export const FILES_BULK_BACKLOG_QUERY =
  "SELECT count(*) FROM files.document " +
  "WHERE bulk AND NOT gone AND failed IS NULL AND held IS NULL AND done < asked " +
  "AND (due <= now() OR lease_until > now())";

export function filesScalerGrantsSql(): string {
  return [
    `GRANT USAGE ON SCHEMA files TO ${KEDA_SCALER_ROLE};`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA files FROM ${KEDA_SCALER_ROLE};`,
    `GRANT SELECT (${FILES_BACKLOG_COLUMNS.join(", ")}) ON files.document TO ${KEDA_SCALER_ROLE};`,
    "",
  ].join("\n");
}

export function filesScalerGrantsJobName(): string {
  const hash = createHash("sha256").update(filesScalerGrantsSql()).update(filesMigrateJobName());
  return `files-scaler-grants-${hash.digest("hex").slice(0, 10)}`;
}

export interface FilesBulkPool {
  deployment: k8s.apps.v1.Deployment;
  scaledObject: k8s.apiextensions.CustomResource;
  pdb: k8s.policy.v1.PodDisruptionBudget;
  grants: k8s.batch.v1.Job;
}

export function installFilesBulkPool(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  files: Files,
  dependsOn: pulumi.Resource[],
): FilesBulkPool {
  const { name } = FILES_BULK;
  const labels = commonLabels(name);

  const deployment = new k8s.apps.v1.Deployment(
    name,
    {
      metadata: { name, namespace: w.namespace, labels },
      spec: {
        replicas: FILES_BULK.minReplicas,
        selector: { matchLabels: labels },
        ...surgeRollout(FILES_ROLLOUT),
        template: filesPodTemplate(w, secrets, { labels, claims: "bulk", nodeGroup: cfg.nodeGroups.batch }),
      },
    },
    { provider: w.provider, dependsOn: [secrets.secret, files.migrate, ...dependsOn], ignoreChanges: ["spec.replicas"] },
  );

  const grants = installScalerGrants(w, cfg, secrets, [files.migrate]);
  const scalerDsn = new k8s.core.v1.Secret(
    FILES_BULK.scalerSecret,
    {
      metadata: { name: FILES_BULK.scalerSecret, namespace: w.namespace, labels },
      stringData: {
        [FILES_BULK.scalerDsnKey]: w.dsn({
          db: FILES_DB,
          via: "direct",
          as: { user: KEDA_SCALER_ROLE, password: cfg.postgres.scalerPassword },
          clusterWide: true,
        }),
      },
    },
    { provider: w.provider },
  );
  const auth = installTriggerAuth(w, {
    name: FILES_BULK.backlogAuth,
    parameter: "connection",
    secretName: FILES_BULK.scalerSecret,
    key: FILES_BULK.scalerDsnKey,
    labels,
    dependsOn: [scalerDsn, ...dependsOn],
  });

  const scaledObject = installQueueScaledObject(w, {
    name,
    deployment,
    labels,
    minReplicas: FILES_BULK.minReplicas,
    maxReplicas: cfg.files.bulkMaxReplicas,
    concurrency: cfg.files.atOnce,
    backlog: { query: FILES_BULK_BACKLOG_QUERY, auth: FILES_BULK.backlogAuth },
    dependsOn: [auth, grants, ...dependsOn],
  });

  const pdb = installPdb(name, w.namespace, w.provider, labels, [deployment]);
  return { deployment, scaledObject, pdb, grants };
}

function installScalerGrants(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): k8s.batch.v1.Job {
  const labels = commonLabels("files-scaler-grants");
  const script = [
    `psql "$FILES_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'`,
    filesScalerGrantsSql(),
    "SQL",
  ].join("\n");
  return new k8s.batch.v1.Job(
    filesScalerGrantsJobName(),
    {
      metadata: { namespace: w.namespace, labels, annotations: { "pulumi.com/deletionPropagationPolicy": "background" } },
      spec: {
        backoffLimit: JOB_DEFAULTS.backoffLimit,
        ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
        template: {
          metadata: { labels },
          spec: {
            enableServiceLinks: false,
            automountServiceAccountToken: false,
            restartPolicy: "OnFailure",
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name: "psql",
                image: "postgres:17-alpine",
                securityContext: hardenedJobSecurityContext(),
                resources: scaledCpuRequest(BOOTSTRAP_JOB_RESOURCES),
                env: [sref("FILES_MIGRATION_DATABASE_URL")],
                command: ["/bin/sh", "-c"],
                args: [script],
              },
            ],
          },
        },
      },
    },
    { provider: w.provider, dependsOn: [secrets.secret, ...dependsOn], ignoreChanges: ["spec"] },
  );
}

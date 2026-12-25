import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { appPullPolicy, backendImage, frontendImage } from "../config/images";
import { commonLabels } from "../platform/namespaces";
import { onNodeGroup } from "../platform/scheduling";
import { hardenedContainerSecurityContext, hardenedJobSecurityContext } from "../platform/security";
import { BACKFILL_POD, BOOTSTRAP_JOB_RESOURCES, JOB_DEFAULTS, LIGHT_WORKER_RESOURCES, UID } from "../constants";
import { bffJobsEnv } from "./bff-jobs-env";
import { AppSecrets, AppWiring, backendEnv, backendQdrantEnv, filesCallerEnv } from "./config";
import { backfillDatabaseEnv } from "./job-env";
import { scaledCpuRequest } from "../config/cpu-requests";
import { toResourceRequirements } from "../config/resources";

type Container = k8s.types.input.core.v1.Container;

export const BACKFILLS_DIR = resolve(__dirname, "../../../../apps/workspace/backfills");
export const SQL_RUNNER = "run-sql.sh";
export const COUNT_RUNNER = "run-count.sh";
export const BACKFILL_PHASES = ["before-readers", "after-switch"] as const;
export type BackfillPhase = (typeof BACKFILL_PHASES)[number];
export const BACKFILL_JOB: Record<BackfillPhase, string> = {
  "before-readers": "app-backfill-before",
  "after-switch": "app-backfill-after",
};
export const BACKFILL_SESSION = "-c statement_timeout=0 -c lock_timeout=30s";
export const BACKFILL_DEADLINE_MINUTES = 60;
export const BACKFILL_DATABASES = ["app", "jobs"] as const;
export type BackfillDatabase = (typeof BACKFILL_DATABASES)[number];
export const COUNT_DATABASES = [...BACKFILL_DATABASES, "checkpoints", "files"] as const;
export type CountDatabase = (typeof COUNT_DATABASES)[number];

const PSQL_IMAGE = "postgres:17-alpine";
const MOUNT = "/backfills";
const EXPIRES = /^drop after release \d{4}-W\d{2}$/;
const NAME = /^[a-z][a-z0-9-]*$/;

interface Common {
  name: string;
  phase: BackfillPhase;
  expires: string;
}
export interface SqlBackfill extends Common {
  kind: "sql";
  database: BackfillDatabase;
  dryRun: string;
  apply: string;
}
export interface QdrantBackfill extends Common {
  kind: "qdrant";
  command: string[];
}
export interface BackendBackfill extends Common {
  kind: "backend";
  command: string[];
}
export interface WorkspaceBackfill extends Common {
  kind: "workspace";
  command: string[];
}
export interface StoredCount extends Common {
  kind: "count";
  database: CountDatabase;
  count: string;
}
export type Backfill = SqlBackfill | QdrantBackfill | BackendBackfill | WorkspaceBackfill | StoredCount;

export const BACKEND_BACKFILL_ENV = [
  "QDRANT_URL",
  "QDRANT_API_KEY",
  "QDRANT_SHARD_NUMBER",
  "QDRANT_REPLICATION_FACTOR",
  "SUMMARY_DB",
  "FRONTEND_INTERNAL_URL",
  "INTERNAL_API_TOKEN",
  "FILES_URL",
  "FILES_TOKEN",
  "FILES_GRANT_TOKEN",
  "FILES_ACTOR",
] as const;

function invalid(name: string, why: string): never {
  throw new Error(`backfill ${name}: ${why}`);
}

function databaseOf<D extends string>(name: string, raw: Record<string, unknown>, known: readonly D[]): D {
  const database = (raw.database ?? "app") as D;
  return known.includes(database) ? database : invalid(name, `database must be one of ${known.join(", ")}, got ${JSON.stringify(database)}`);
}

function sqlFileOf(dir: string, name: string, raw: Record<string, unknown>, key: string): string {
  const file = raw[key];
  if (typeof file === "string" && file.endsWith(".sql") && existsSync(resolve(dir, name, file))) return file;
  return invalid(name, `${key} must name a .sql file beside backfill.json, got ${JSON.stringify(file)}`);
}

function readManifest(dir: string, name: string): Backfill {
  if (!NAME.test(name)) invalid(name, "the directory name is not lower-case words joined by hyphens");
  const text = readFileSync(resolve(dir, name, "backfill.json"), "utf8");
  const raw = JSON.parse(text) as Record<string, unknown>;
  const { expires, kind, phase } = raw;
  if (typeof expires !== "string" || !EXPIRES.test(expires)) {
    invalid(name, `expires must read "drop after release YYYY-Www", got ${JSON.stringify(expires)}`);
  }
  if (!text.startsWith(`{"expires": "${expires}"`)) {
    invalid(name, 'the first line must open with {"expires": …}, where check_legacy_expiry reads the marker');
  }
  if (!BACKFILL_PHASES.includes(phase as BackfillPhase)) {
    invalid(name, `phase must be one of ${BACKFILL_PHASES.join(", ")}, got ${JSON.stringify(phase)}`);
  }
  const common = { name, expires, phase: phase as BackfillPhase };
  if (kind === "sql") {
    return {
      ...common,
      kind,
      dryRun: sqlFileOf(dir, name, raw, "dryRun"),
      apply: sqlFileOf(dir, name, raw, "apply"),
      database: databaseOf(name, raw, BACKFILL_DATABASES),
    };
  }
  if (kind === "count") {
    return { ...common, kind, count: sqlFileOf(dir, name, raw, "count"), database: databaseOf(name, raw, COUNT_DATABASES) };
  }
  if (kind === "qdrant" || kind === "backend" || kind === "workspace") {
    const { command } = raw;
    if (!Array.isArray(command) || command.length === 0 || !command.every((c) => typeof c === "string" && c)) {
      invalid(name, "command must be the argv to run in the image (qdrant, backend: the dry run's)");
    }
    return { ...common, kind, command: command as string[] };
  }
  return invalid(name, `kind must be sql, count, qdrant, backend or workspace, got ${JSON.stringify(kind)}`);
}

export function loadBackfills(dir = BACKFILLS_DIR): Backfill[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => readManifest(dir, name));
}

export function sqlFiles(backfills: Backfill[], dir = BACKFILLS_DIR): Record<string, string> {
  const runners = [SQL_RUNNER, COUNT_RUNNER].map((runner) => [runner, readFileSync(resolve(dir, runner), "utf8")]);
  const files: Record<string, string> = Object.fromEntries(runners);
  for (const b of backfills) {
    if (b.kind === "count") files[`${b.name}.count.sql`] = readFileSync(resolve(dir, b.name, b.count), "utf8");
    if (b.kind !== "sql") continue;
    files[`${b.name}.dry-run.sql`] = readFileSync(resolve(dir, b.name, b.dryRun), "utf8");
    files[`${b.name}.apply.sql`] = readFileSync(resolve(dir, b.name, b.apply), "utf8");
  }
  return files;
}

function psqlContainer(name: string, database: CountDatabase, command: string[]): Container {
  // The checkpoints are reached through PgBouncer, which refuses startup options.
  const session = database === "checkpoints" ? [] : [{ name: "PGOPTIONS", value: BACKFILL_SESSION }];
  return {
    name,
    image: PSQL_IMAGE,
    securityContext: hardenedJobSecurityContext(),
    resources: scaledCpuRequest(BOOTSTRAP_JOB_RESOURCES),
    env: [...backfillDatabaseEnv(database), ...session],
    command,
    volumeMounts: [{ name: "backfills", mountPath: MOUNT, readOnly: true }],
  };
}

function sqlContainer(b: SqlBackfill): Container {
  return psqlContainer(b.name, b.database, [
    "sh",
    `${MOUNT}/${SQL_RUNNER}`,
    b.name,
    b.phase,
    `${MOUNT}/${b.name}.dry-run.sql`,
    `${MOUNT}/${b.name}.apply.sql`,
  ]);
}

function countContainer(b: StoredCount): Container {
  return psqlContainer(b.name, b.database, ["sh", `${MOUNT}/${COUNT_RUNNER}`, b.name, b.phase, `${MOUNT}/${b.name}.count.sql`]);
}

export const QDRANT_SEQUENCE = 'set -e; "$@"; "$@" --apply; "$@" --check';

function backendBackfillEnv(w: AppWiring): Container["env"] {
  const wanted = new Set<string>(BACKEND_BACKFILL_ENV);
  return [...backendEnv(w), ...filesCallerEnv("maintenance")].filter((e) => typeof e.name === "string" && wanted.has(e.name));
}

function backendImageContainer(w: AppWiring, cfg: DeployConfig, b: QdrantBackfill | BackendBackfill): Container {
  return {
    name: b.name,
    image: backendImage(cfg),
    imagePullPolicy: appPullPolicy(cfg, backendImage(cfg)),
    securityContext: {
      ...hardenedContainerSecurityContext(),
      runAsNonRoot: true,
      runAsUser: UID.backend,
      runAsGroup: UID.backend,
    },
    resources: scaledCpuRequest(LIGHT_WORKER_RESOURCES),
    env: b.kind === "qdrant" ? backendQdrantEnv(w) : backendBackfillEnv(w),
    command: ["sh", "-c", QDRANT_SEQUENCE, b.name, ...b.command],
  };
}

function workspaceContainer(w: AppWiring, cfg: DeployConfig, b: WorkspaceBackfill): Container {
  return {
    name: b.name,
    image: frontendImage(cfg),
    imagePullPolicy: appPullPolicy(cfg, frontendImage(cfg)),
    securityContext: {
      ...hardenedContainerSecurityContext(),
      runAsNonRoot: true,
      runAsUser: UID.frontend,
      runAsGroup: UID.frontend,
    },
    resources: toResourceRequirements(cfg.bffJobs.resources),
    env: bffJobsEnv(w),
    command: b.command,
  };
}

function containerFor(w: AppWiring, cfg: DeployConfig, b: Backfill): Container {
  if (b.kind === "sql") return sqlContainer(b);
  if (b.kind === "count") return countContainer(b);
  if (b.kind === "workspace") return workspaceContainer(w, cfg, b);
  return backendImageContainer(w, cfg, b);
}

export function installBackfills(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  phase: BackfillPhase,
  dependsOn: pulumi.Resource[],
  backfills: Backfill[] = loadBackfills(),
): k8s.batch.v1.Job | undefined {
  const due = backfills.filter((b) => b.phase === phase);
  if (due.length === 0) return undefined;
  const name = BACKFILL_JOB[phase];
  const files = sqlFiles(due);
  const digest = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 10);
  const scripts = new k8s.core.v1.ConfigMap(
    `${name}-scripts`,
    { metadata: { namespace: w.namespace, labels: commonLabels(name) }, data: files },
    { provider: w.provider },
  );
  return new k8s.batch.v1.Job(
    name,
    {
      metadata: { namespace: w.namespace, labels: commonLabels(name) },
      spec: {
        backoffLimit: 1,
        activeDeadlineSeconds: BACKFILL_DEADLINE_MINUTES * 60,
        ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
        template: {
          metadata: {
            labels: commonLabels(BACKFILL_POD),
            // Runs again when the app that writes the rows moves, not on every commit (digest pins).
            annotations: { "deploy/app-images": `${backendImage(cfg)} ${frontendImage(cfg)}`, "deploy/backfills": digest },
          },
          spec: {
            enableServiceLinks: false,
            imagePullSecrets: w.imagePullSecrets,
            restartPolicy: "Never",
            ...onNodeGroup(cfg.nodeGroups.app),
            volumes: [{ name: "backfills", configMap: { name: scripts.metadata.name } }],
            initContainers: due.map((b) => containerFor(w, cfg, b)),
            containers: [
              {
                name: "done",
                image: PSQL_IMAGE,
                securityContext: hardenedJobSecurityContext(),
                resources: scaledCpuRequest(BOOTSTRAP_JOB_RESOURCES),
                command: ["sh", "-c", `echo '{"event":"backfill.phase","phase":"${phase}","backfills":${due.length}}'`],
              },
            ],
          },
        },
      },
    },
    {
      provider: w.provider,
      dependsOn: [secrets.secret, scripts, ...dependsOn],
      customTimeouts: { create: `${BACKFILL_DEADLINE_MINUTES + 5}m`, update: `${BACKFILL_DEADLINE_MINUTES + 5}m` },
    },
  );
}

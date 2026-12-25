import type * as k8s from "@pulumi/kubernetes";
import type { DeployConfig } from "../config";
import { sref } from "./config";

type EnvVar = k8s.types.input.core.v1.EnvVar;

export function migrationEnv(): EnvVar[] {
  return [sref("APP_MIGRATION_DATABASE_URL")];
}

const DATABASE_URL_KEY = { jobs: "LISTEN_DB_URL", checkpoints: "CHECKPOINT_DB", files: "FILES_MIGRATION_DATABASE_URL" } as const;

export function backfillDatabaseEnv(database: "app" | keyof typeof DATABASE_URL_KEY): EnvVar[] {
  if (database === "app") return migrationEnv();
  return [{ name: "APP_MIGRATION_DATABASE_URL", valueFrom: sref(DATABASE_URL_KEY[database]).valueFrom }];
}

export function auditSchemaEnv(): EnvVar[] {
  return [sref("WORKOS_API_KEY")];
}

export function authzCatalogEnv(cfg: DeployConfig): EnvVar[] {
  return [
    sref("WORKOS_API_KEY"),
    { name: "PLATFORM_ORG_EXTERNAL_ID", value: cfg.auth.platformOrgExternalId },
  ];
}

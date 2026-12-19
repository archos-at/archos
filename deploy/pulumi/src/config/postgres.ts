import * as pulumi from "@pulumi/pulumi";
import { createHmac } from "node:crypto";
import { num, positiveInt } from "./readers";
import { type BarmanBackups, loadBarmanBackups } from "./barman-backups";
export type { BarmanEncryption } from "./barman-backups";

export function derivedScalerPassword(appPassword: pulumi.Output<string>, label = "grid-keda-scaler"): pulumi.Output<string> {
  return pulumi.secret(
    appPassword.apply((password) => createHmac("sha256", password).update(label).digest("base64url")),
  );
}

export interface PostgresConfig {
  instances: number;
  pooler: {
    instances: number;
    poolSize: number;
    image: string;
  };
  storageSize: string;
  appUser: string;
  appPassword: pulumi.Output<string>;
  runtimePassword: pulumi.Output<string>;
  scalerPassword: pulumi.Output<string>;
  filesPassword: pulumi.Output<string>;
  filesRuntimePassword: pulumi.Output<string>;
  primaryUpdateStrategy: "unsupervised" | "supervised";
  backups: BarmanBackups;
}

export function loadPostgres(cfg: pulumi.Config): PostgresConfig {
  const backups = loadBarmanBackups(cfg, {
    prefix: "pg",
    endpoint: "http://seaweedfs:8333",
    bucket: "grid-pg-backups",
    retention: "30d",
    schedule: "0 0 2 * * *",
    holds: "all three databases (conversations, LangGraph checkpoints, the whole app schema)",
  });
  return {
    instances: num(cfg, "pgInstances", 1),
    pooler: {
      instances: positiveInt(cfg, "pgPoolerInstances", 2),
      poolSize: positiveInt(cfg, "pgPoolerPoolSize", 12),
      image:
        cfg.get("pgPoolerImage") ??
        "ghcr.io/cloudnative-pg/pgbouncer:1.26.2-202612161030-trixie@sha256:8f0205cc5aa3d5ee98a28183f41459a4d47cf83c7fa1a9b93ee19734d5c3e18d",
    },
    storageSize: cfg.get("pgStorageSize") ?? "20Gi",
    appUser: cfg.get("pgAppUser") ?? "agent",
    appPassword: cfg.requireSecret("pgAppPassword"),
    runtimePassword: cfg.requireSecret("pgRuntimePassword"),
    scalerPassword: cfg.getSecret("pgScalerPassword") ?? derivedScalerPassword(cfg.requireSecret("pgAppPassword")),
    filesPassword: cfg.getSecret("pgFilesPassword") ?? derivedScalerPassword(cfg.requireSecret("pgAppPassword"), "files-role"),
    filesRuntimePassword:
      cfg.getSecret("pgFilesRuntimePassword") ?? derivedScalerPassword(cfg.requireSecret("pgAppPassword"), "files-runtime-role"),
    primaryUpdateStrategy:
      cfg.get("pgPrimaryUpdateStrategy") === "supervised" ? "supervised" : "unsupervised",
    backups,
  };
}

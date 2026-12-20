import * as pulumi from "@pulumi/pulumi";
import { GOTENBERG_SLOTS_PER_REPLICA, renditionCeiling } from "../rendition-sizing";
import type { FilesConfig } from "./files";
import type { ImagesConfig } from "./images";
import { bool, num } from "./readers";
import type { ResourceSpec } from "./resources";

export interface GotenbergConfig {
  enabled: boolean;
  image: string;
  replicas: number;
}

export interface FolderCardsWorkerConfig {
  resources: ResourceSpec;
  minReplicas: number;
  maxReplicas: number;
  concurrency: number;
  drainSeconds: number;
}

export interface BffJobsConfig {
  resources: ResourceSpec;
  minReplicas: number;
  maxReplicas: number;
  concurrency: number;
  drainSeconds: number;
  maxPerOrg: number;
}

export interface KedaConfig { install: boolean }

export interface ProviderLimitsConfig {
  limitCeiling: number;
  modelLimitCeiling: number;
}

export function assertBffJobsRunsSchedules(enabled: boolean, minReplicas: number): void {
  const why =
    "the bff-jobs pool is the only worker of the scheduled automations and the maintenance sweeps " +
    "(Hatchet crons, apps/workspace/bff/scheduling/tasks.ts), and KEDA scales it on the bff-job backlog only, " +
    "so without a running replica nothing fires or prunes.";
  if (!enabled) throw new Error(`bffJobsEnabled=false is refused: ${why}`);
  if (minReplicas < 1) throw new Error(`bffJobsMinReplicas must be at least 1, not ${minReplicas}: ${why}`);
}

export function assertFolderCardsWorkerRunsSchedules(minReplicas: number): void {
  if (minReplicas >= 1) return;
  throw new Error(
    `folderCardsWorkerMinReplicas must be at least 1, not ${minReplicas}: the folder-cards worker is the only worker ` +
      "of the folder-cards-sweep and folder-cards-reconcile crons, and KEDA scales it on the folder-cards-build " +
      "backlog only, so without a running replica no changed folder is ever queued.",
  );
}

export function gotenbergImage(images: Pick<ImagesConfig, "registry" | "tag">, override: string | undefined): string {
  return override ?? `${images.registry}/gotenberg:${images.tag}`;
}

export function loadWorkers(
  cfg: pulumi.Config,
  files: Pick<FilesConfig, "replicas" | "bulkMaxReplicas">,
  images: Pick<ImagesConfig, "registry" | "tag">,
): { gotenberg: GotenbergConfig; folderCardsWorker: FolderCardsWorkerConfig; bffJobs: BffJobsConfig; keda: KedaConfig; providerLimits: ProviderLimitsConfig } {
  const bffJobsMinReplicas = num(cfg, "bffJobsMinReplicas", 1);
  assertBffJobsRunsSchedules(cfg.getBoolean("bffJobsEnabled") !== false, bffJobsMinReplicas);
  const folderCardsMinReplicas = num(cfg, "folderCardsWorkerMinReplicas", 1);
  assertFolderCardsWorkerRunsSchedules(folderCardsMinReplicas);
  return {
    gotenberg: {
      enabled: bool(cfg, "gotenbergEnabled", true),
      image: gotenbergImage(images, cfg.get("gotenbergImage")),
      replicas: Math.max(
        1,
        num(
          cfg,
          "gotenbergReplicas",
          Math.ceil(renditionCeiling({ files }) / GOTENBERG_SLOTS_PER_REPLICA),
        ),
      ),
    },
    folderCardsWorker: {
      resources: {
        requestsCpu: cfg.get("folderCardsWorkerRequestsCpu") ?? "250m",
        requestsMemory: cfg.get("folderCardsWorkerRequestsMemory") ?? "1Gi",
        limitsCpu: cfg.get("folderCardsWorkerLimitsCpu") ?? "1",
        limitsMemory: cfg.get("folderCardsWorkerLimitsMemory") ?? "2Gi",
      },
      minReplicas: folderCardsMinReplicas,
      maxReplicas: Math.max(folderCardsMinReplicas, num(cfg, "folderCardsWorkerMaxReplicas", 2)),
      concurrency: Math.max(1, num(cfg, "folderCardsWorkerConcurrency", 2)),
      drainSeconds: Math.max(30, num(cfg, "folderCardsWorkerDrainSeconds", 180)),
    },
    bffJobs: {
      resources: {
        requestsCpu: cfg.get("bffJobsRequestsCpu") ?? "250m",
        requestsMemory: cfg.get("bffJobsRequestsMemory") ?? "512Mi",
        limitsCpu: cfg.get("bffJobsLimitsCpu") ?? "1",
        limitsMemory: cfg.get("bffJobsLimitsMemory") ?? "2Gi",
      },
      minReplicas: bffJobsMinReplicas,
      maxReplicas: Math.max(1, num(cfg, "bffJobsMaxReplicas", 4)),
      concurrency: Math.max(1, num(cfg, "bffJobsConcurrency", 2)),
      drainSeconds: Math.max(15, num(cfg, "bffJobsDrainSeconds", 60)),
      maxPerOrg: Math.max(0, num(cfg, "bffJobsMaxPerOrg", 0)),
    },
    keda: { install: cfg.getBoolean("installKeda") ?? true },
    providerLimits: {
      limitCeiling: Math.max(1, num(cfg, "providerLimitCeiling", 128)),
      modelLimitCeiling: Math.max(1, num(cfg, "providerModelLimitCeiling", 32)),
    },
  };
}

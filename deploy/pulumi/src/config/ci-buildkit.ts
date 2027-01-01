import * as pulumi from "@pulumi/pulumi";
import type { RunnerSetConfig } from "./ci-runners";
import { bool, positiveInt } from "./readers";
import { storageClass } from "./storage-class";

export interface CiBuildkitConfig {
  enabled: boolean;
  storageClass: string;
  cacheSizeGi: number;
}

export function loadCiBuildkit(cfg: pulumi.Config, release: RunnerSetConfig): CiBuildkitConfig {
  const buildkit: CiBuildkitConfig = {
    enabled: bool(cfg, "ciReleaseRunnersBuildkitEnabled", false),
    storageClass: storageClass(cfg, "ciReleaseRunnersBuildkitStorageClass", "storageClass"),
    cacheSizeGi: positiveInt(cfg, "ciReleaseRunnersBuildkitCacheSizeGi", 100),
  };
  if (buildkit.enabled && !release.enabled) {
    throw new Error(
      "grid-oib:ciReleaseRunnersBuildkitEnabled requires grid-oib:ciReleaseRunnersEnabled: the release runners are " +
        "the builder's only clients, and it runs on their machine.",
    );
  }
  return buildkit;
}

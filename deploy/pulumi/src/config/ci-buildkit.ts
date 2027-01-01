import * as pulumi from "@pulumi/pulumi";
import type { RunnerSetConfig } from "./ci-runners";
import { bool, positiveInt } from "./readers";
import { storageClass } from "./storage-class";

const OWN_BUILD = /^ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/;

export interface CiBuildkitConfig {
  enabled: boolean;
  image: string;
  storageClass: string;
  cacheSizeGi: number;
}

export function loadCiBuildkit(cfg: pulumi.Config, release: RunnerSetConfig): CiBuildkitConfig {
  const buildkit: CiBuildkitConfig = {
    enabled: bool(cfg, "ciReleaseRunnersBuildkitEnabled", false),
    image: cfg.get("ciReleaseRunnersBuildkitImage")?.trim() ?? "",
    storageClass: storageClass(cfg, "ciReleaseRunnersBuildkitStorageClass", "storageClass"),
    cacheSizeGi: positiveInt(cfg, "ciReleaseRunnersBuildkitCacheSizeGi", 100),
  };
  if (buildkit.enabled && !release.enabled) {
    throw new Error(
      "grid-oib:ciReleaseRunnersBuildkitEnabled requires grid-oib:ciReleaseRunnersEnabled: the release runners are " +
        "the builder's only clients, and it runs on their machine.",
    );
  }
  if (buildkit.enabled && !OWN_BUILD.test(buildkit.image)) {
    throw new Error(
      `grid-oib:ciReleaseRunnersBuildkitImage must name the builder by digest (ghcr.io/...@sha256:<64 hex>), got ` +
        `"${buildkit.image}": ci-buildkit-image.yml reports the digest of each build.`,
    );
  }
  return buildkit;
}

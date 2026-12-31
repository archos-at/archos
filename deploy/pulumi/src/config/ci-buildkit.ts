import * as pulumi from "@pulumi/pulumi";
import type { CiRunnersConfig } from "./ci-runners";
import { bool, positiveInt } from "./readers";
import { storageClass } from "./storage-class";

export interface CiBuildkitConfig {
  enabled: boolean;
  storageClass: string;
  cacheSizeGi: number;
}

export function loadCiBuildkit(cfg: pulumi.Config, runners: CiRunnersConfig): CiBuildkitConfig {
  const buildkit: CiBuildkitConfig = {
    enabled: bool(cfg, "ciBuildkitEnabled", false),
    storageClass: storageClass(cfg, "ciBuildkitStorageClass", "storageClass"),
    cacheSizeGi: positiveInt(cfg, "ciBuildkitCacheSizeGi", 100),
  };
  if (buildkit.enabled) refuseUnsafeCiBuildkit(runners);
  return buildkit;
}

function refuseUnsafeCiBuildkit(runners: CiRunnersConfig): void {
  if (!runners.enabled) {
    throw new Error(
      "grid-oib:ciBuildkitEnabled requires grid-oib:ciRunnersEnabled: the runners are the builder's only clients, " +
        "and its NetworkPolicy lets no other pod in.",
    );
  }
  if (!runners.nodeGroup) {
    throw new Error(
      "grid-oib:ciBuildkitEnabled requires grid-oib:ciRunnersNodeGroup: the builder runs with seccomp and AppArmor " +
        "off, and belongs on no node staging runs on.",
    );
  }
}

import * as pulumi from "@pulumi/pulumi";
import type { RunnerSetConfig } from "./ci-runners";
import { quantityBytes } from "./quantity";
import { bool, positiveInt } from "./readers";
import { storageClass } from "./storage-class";

const OWN_BUILD = /^ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/;
const GI = 2 ** 30;
const SYSTEM_MEMORY_GI = 8;
// A request below a runner's gives the builder the higher oom_score_adj, and gets it evicted first.
export const BUILDKIT_MEMORY = { request: "4Gi", limit: "32Gi" };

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
  if (release.enabled) refuseOvercommittedReleaseMachine(cfg, release, buildkit.enabled);
  return buildkit;
}

function refuseOvercommittedReleaseMachine(cfg: pulumi.Config, release: RunnerSetConfig, builder: boolean): void {
  const nodeGi = positiveInt(cfg, "ciReleaseRunnersNodeMemoryGi", 60);
  const runnersGi = (release.maxRunners * quantityBytes(release.resources.limits.memory)) / GI;
  const builderGi = builder ? quantityBytes(BUILDKIT_MEMORY.limit) / GI : 0;
  const neededGi = runnersGi + builderGi + SYSTEM_MEMORY_GI;
  if (neededGi > nodeGi) {
    throw new Error(
      `The release machine is overcommitted: ${release.maxRunners} runners (${runnersGi} Gi), the builder ` +
        `(${builderGi} Gi) and the system (${SYSTEM_MEMORY_GI} Gi) need ${neededGi} Gi, and ` +
        `grid-oib:ciReleaseRunnersNodeMemoryGi is ${nodeGi}. A build could then get a deploy killed.`,
    );
  }
  const runnerRequest = quantityBytes(release.resources.requests.memory);
  if (builder && runnerRequest <= quantityBytes(BUILDKIT_MEMORY.request)) {
    throw new Error(
      `grid-oib:ciReleaseRunnersRequestsMemory must exceed the builder's ${BUILDKIT_MEMORY.request}: the kernel ` +
        "kills the pod with the smaller request first, and that must not be a deploy.",
    );
  }
}

import * as pulumi from "@pulumi/pulumi";
import { bool, nodeGroup, num, positiveInt, wholeNumber } from "./readers";
import { storageClass } from "./storage-class";

export interface RunnerSetConfig {
  enabled: boolean;
  githubConfigUrl: string;
  githubApp: { appId: string; installationId: string; privateKey: pulumi.Output<string> };
  image: string;
  scaleSetName: string;
  runnerGroup?: string;
  minRunners: number;
  maxRunners: number;
  resources: { requests: { cpu: string; memory: string }; limits: { cpu: string; memory: string } };
  scratch: { onNodeDisk: boolean; storageClass: string; size: string };
  nodeGroup?: string;
}

export interface CiRunnersConfig extends RunnerSetConfig {
  cache: { enabled: boolean; imageMirror: boolean; storageClass: string; size: string };
}

export const CI_RUNNERS_SCALE_SET = "dev-cluster";
export const CI_RELEASE_SCALE_SET = "dev-release";
export const CI_IMAGE_MIRROR_NODE_PORT = 30500;
const DIGEST_PINNED = /@sha256:[a-f0-9]{64}$/;
const ORGANIZATION_URL = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/?$/;
const OTHER_NODE_GROUPS = ["nodeGroupApp", "nodeGroupData", "nodeGroupBatch"];

type Prefix = "ciRunners" | "ciReleaseRunners";
type Resources = RunnerSetConfig["resources"];

export function loadCiRunners(cfg: pulumi.Config): CiRunnersConfig {
  const runners: CiRunnersConfig = {
    enabled: bool(cfg, "ciRunnersEnabled", false),
    githubConfigUrl: cfg.get("ciRunnersGithubConfigUrl") ?? "https://github.com/archos-at/archos",
    githubApp: githubApp(cfg, "ciRunners"),
    image: cfg.get("ciRunnersImage")?.trim() ?? "",
    scaleSetName: cfg.get("ciRunnersScaleSetName") ?? CI_RUNNERS_SCALE_SET,
    minRunners: Math.max(0, num(cfg, "ciRunnersMinRunners", 0)),
    maxRunners: Math.max(1, num(cfg, "ciRunnersMaxRunners", 3)),
    resources: resources(cfg, "ciRunners", {
      requests: { cpu: "250m", memory: "4Gi" },
      limits: { cpu: "3", memory: "7Gi" },
    }),
    scratch: scratch(cfg, "ciRunners"),
    nodeGroup: nodeGroup(cfg, "ciRunnersNodeGroup"),
    cache: {
      enabled: bool(cfg, "ciCacheEnabled", false),
      imageMirror: bool(cfg, "ciCacheImageMirror", false),
      storageClass: storageClass(cfg, "ciCacheStorageClass", "storageClass"),
      size: cfg.get("ciCacheSize") ?? "50Gi",
    },
  };
  if (runners.enabled) refuseUnsafeCiRunners(cfg, runners);
  return runners;
}

export function loadCiReleaseRunners(cfg: pulumi.Config, runners: CiRunnersConfig): RunnerSetConfig {
  const release: RunnerSetConfig = {
    enabled: bool(cfg, "ciReleaseRunnersEnabled", false),
    githubConfigUrl: cfg.get("ciReleaseRunnersGithubConfigUrl") ?? "https://github.com/archos-at",
    githubApp: githubApp(cfg, "ciReleaseRunners"),
    image: cfg.get("ciReleaseRunnersImage")?.trim() ?? "",
    scaleSetName: CI_RELEASE_SCALE_SET,
    runnerGroup: cfg.get("ciReleaseRunnersRunnerGroup")?.trim() || undefined,
    minRunners: wholeNumber(cfg, "ciReleaseRunnersMinRunners", 1),
    maxRunners: positiveInt(cfg, "ciReleaseRunnersMaxRunners", 3),
    // Memory request and limit are equal, so node pressure never picks a deploy for eviction first.
    resources: resources(cfg, "ciReleaseRunners", {
      requests: { cpu: "500m", memory: "6Gi" },
      limits: { cpu: "4", memory: "6Gi" },
    }),
    scratch: scratch(cfg, "ciReleaseRunners"),
    nodeGroup: nodeGroup(cfg, "ciReleaseRunnersNodeGroup"),
  };
  if (release.enabled) refuseUnsafeCiReleaseRunners(cfg, release, runners);
  return release;
}

function githubApp(cfg: pulumi.Config, prefix: Prefix): RunnerSetConfig["githubApp"] {
  return {
    appId: cfg.get(`${prefix}GithubAppId`) ?? "",
    installationId: cfg.get(`${prefix}GithubAppInstallationId`) ?? "",
    privateKey: cfg.getSecret(`${prefix}GithubAppPrivateKey`) ?? pulumi.secret(""),
  };
}

function resources(cfg: pulumi.Config, prefix: Prefix, fallback: Resources): Resources {
  return {
    requests: {
      cpu: cfg.get(`${prefix}RequestsCpu`) ?? fallback.requests.cpu,
      memory: cfg.get(`${prefix}RequestsMemory`) ?? fallback.requests.memory,
    },
    limits: {
      cpu: cfg.get(`${prefix}LimitsCpu`) ?? fallback.limits.cpu,
      memory: cfg.get(`${prefix}LimitsMemory`) ?? fallback.limits.memory,
    },
  };
}

function scratch(cfg: pulumi.Config, prefix: Prefix): RunnerSetConfig["scratch"] {
  return {
    onNodeDisk: bool(cfg, `${prefix}ScratchOnNodeDisk`, false),
    storageClass: storageClass(cfg, `${prefix}ScratchStorageClass`, "storageClass"),
    size: cfg.get(`${prefix}ScratchSize`) ?? "15Gi",
  };
}

function requireNetworkPolicies(cfg: pulumi.Config, key: string, because: string): void {
  if (!bool(cfg, "networkPolicies", true)) {
    throw new Error(`grid-oib:${key} requires grid-oib:networkPolicies: ${because}`);
  }
}

function requireGithubAppAndPinnedImage(cfg: pulumi.Config, prefix: Prefix, set: RunnerSetConfig): void {
  const hasPrivateKey = cfg.getSecret(`${prefix}GithubAppPrivateKey`) !== undefined;
  if (!set.githubApp.appId || !set.githubApp.installationId || !hasPrivateKey) {
    throw new Error(
      `grid-oib:${prefix}Enabled needs the GitHub App the controller registers runners with: ` +
        `${prefix}GithubAppId, ${prefix}GithubAppInstallationId and (with --secret) ${prefix}GithubAppPrivateKey.`,
    );
  }
  if (!DIGEST_PINNED.test(set.image)) {
    throw new Error(
      `grid-oib:${prefix}Image must name the runner image by digest (<image>@sha256:<64 hex>), got "${set.image}": ` +
        "a tag lets the toolchain change under a run that did not change it.",
    );
  }
}

function requireRunnersBounds(prefix: Prefix, set: RunnerSetConfig): void {
  if (set.minRunners > set.maxRunners) {
    throw new Error(
      `grid-oib:${prefix}MinRunners (${set.minRunners}) exceeds ${prefix}MaxRunners (${set.maxRunners}).`,
    );
  }
}

function refuseUnsafeCiRunners(cfg: pulumi.Config, runners: CiRunnersConfig): void {
  requireNetworkPolicies(
    cfg,
    "ciRunnersEnabled",
    "a runner runs a pull request's code, and its NetworkPolicy is what keeps it off every in-cluster address but DNS.",
  );
  requireGithubAppAndPinnedImage(cfg, "ciRunners", runners);
  if (runners.scratch.onNodeDisk && !runners.nodeGroup) {
    throw new Error(
      "grid-oib:ciRunnersScratchOnNodeDisk requires grid-oib:ciRunnersNodeGroup: jobs that fill the disk of a node " +
        "staging runs on get staging's pods evicted.",
    );
  }
  const unpinned = OTHER_NODE_GROUPS.filter((key) => !nodeGroup(cfg, key));
  if (runners.nodeGroup && unpinned.length > 0) {
    throw new Error(
      `grid-oib:ciRunnersNodeGroup requires ${unpinned.map((key) => `grid-oib:${key}`).join(", ")}: IPAX cannot taint a ` +
        "group, so pods without one of their own move onto the runners' nodes.",
    );
  }
  if (runners.nodeGroup && runners.nodeGroup === nodeGroup(cfg, "nodeGroupApp")) {
    throw new Error(
      `grid-oib:ciRunnersNodeGroup must not be grid-oib:nodeGroupApp ("${runners.nodeGroup}"): the ARC controller ` +
        "and listeners hold the GitHub App key and run there.",
    );
  }
  if (runners.cache.imageMirror && !runners.image.startsWith("ghcr.io/")) {
    throw new Error(`grid-oib:ciCacheImageMirror mirrors ghcr.io, and grid-oib:ciRunnersImage is "${runners.image}".`);
  }
  requireRunnersBounds("ciRunners", runners);
}

function refuseUnsafeCiReleaseRunners(cfg: pulumi.Config, release: RunnerSetConfig, runners: CiRunnersConfig): void {
  requireNetworkPolicies(cfg, "ciReleaseRunnersEnabled", "a release runner holds secrets, and its policy is what limits them.");
  requireGithubAppAndPinnedImage(cfg, "ciReleaseRunners", release);
  requireOwnMachine(cfg, release, runners);
  if (!release.image.startsWith("ghcr.io/")) {
    throw new Error(
      `grid-oib:ciReleaseRunnersImage must be pulled from ghcr.io itself, got "${release.image}": the cluster's image ` +
        "mirror runs on the nodes that run pull request code.",
    );
  }
  if (!release.runnerGroup || release.runnerGroup.toLowerCase() === "default") {
    throw new Error(
      "grid-oib:ciReleaseRunnersRunnerGroup must name a runner group other than the default one: every repository of " +
        "the organization may use the default group.",
    );
  }
  if (!ORGANIZATION_URL.test(release.githubConfigUrl)) {
    throw new Error(
      `grid-oib:ciReleaseRunnersGithubConfigUrl must be the organization's URL, got "${release.githubConfigUrl}": ` +
        "runner groups do not exist for a single repository.",
    );
  }
  if (runners.enabled && runners.scaleSetName === release.scaleSetName) {
    throw new Error(
      `grid-oib:ciRunnersScaleSetName must not be "${release.scaleSetName}": pull-request jobs and release jobs ` +
        "would ask for runners by the same name.",
    );
  }
  requireRunnersBounds("ciReleaseRunners", release);
}

// IPAX cannot taint a node group, so a group stays one kind of workload's only when every other kind is pinned elsewhere.
function requireOwnMachine(cfg: pulumi.Config, release: RunnerSetConfig, runners: CiRunnersConfig): void {
  if (!release.nodeGroup) {
    throw new Error(
      "grid-oib:ciReleaseRunnersEnabled requires grid-oib:ciReleaseRunnersNodeGroup: its jobs hold secrets, and " +
        "belong on a machine that never runs a pull request's code.",
    );
  }
  const shared = ["ciRunnersNodeGroup", ...OTHER_NODE_GROUPS].filter((key) => nodeGroup(cfg, key) === release.nodeGroup);
  if (shared.length > 0) {
    throw new Error(
      `grid-oib:ciReleaseRunnersNodeGroup ("${release.nodeGroup}") is also ${shared.map((key) => `grid-oib:${key}`).join(", ")}: ` +
        "the release runners need a node group nothing else is pinned to.",
    );
  }
  const pullRequestRunners = runners.enabled ? ["ciRunnersNodeGroup"] : [];
  const unpinned = [...pullRequestRunners, ...OTHER_NODE_GROUPS].filter((key) => !nodeGroup(cfg, key));
  if (unpinned.length > 0) {
    throw new Error(
      `grid-oib:ciReleaseRunnersEnabled requires ${unpinned.map((key) => `grid-oib:${key}`).join(", ")}: a pod without ` +
        "a node group of its own can land on the release machine.",
    );
  }
}

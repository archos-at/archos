import type * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CiBuildkitConfig } from "../config/ci-buildkit";
import type { RunnerSetConfig } from "../config/ci-runners";
import { installCiBuildkit } from "./ci-buildkit";
import {
  ARC_RELEASE_NAMESPACE,
  installRunnerSet,
  type ArcController,
  type RunnerFiles,
  type RunnerService,
  type RunnerSet,
} from "./ci-runners";
import { GATEWAY_NAME } from "./gateway";

export const CI_RELEASE_PRIORITY_CLASS = "ci-release";

const GUARD_DIR = "/etc/job-guard";

// The job debugger can run commands before the guard; with an empty file for its library a debugged job fails.
export const JOB_GUARD: RunnerFiles = {
  resourceName: "arc-release-job-guard",
  name: "job-guard",
  data: { "job-started.sh": readFileSync(join(__dirname, "release-job-guard.sh"), "utf8"), "no-debugger": "" },
  env: [{ name: "ACTIONS_RUNNER_HOOK_JOB_STARTED", value: `${GUARD_DIR}/job-started.sh` }],
  mounts: [
    { mountPath: GUARD_DIR },
    { mountPath: "/home/runner/bin/Microsoft.DevTunnels.Connections.dll", subPath: "no-debugger" },
  ],
};

export const RELEASE_SET: RunnerSet = {
  namespace: ARC_RELEASE_NAMESPACE,
  resourceNames: {
    isolation: "arc-release-isolation",
    githubApp: "arc-release-github-app",
    scaleSet: "arc-release-scale-set",
    priorityClass: "arc-release-priority",
  },
  priorityClass: { name: CI_RELEASE_PRIORITY_CLASS, value: 100_000 },
  podAnnotations: { "cluster-autoscaler.kubernetes.io/safe-to-evict": "false" },
  protect: true,
  files: JOB_GUARD,
};

// Cilium answers the cluster's public address with these pods, and an ipBlock never matches a pod.
export const EDGE_PODS: RunnerService = {
  resources: [],
  target: {
    namespace: "envoy-gateway-system",
    podLabels: { "gateway.envoyproxy.io/owning-gateway-name": GATEWAY_NAME },
    port: 10443,
  },
};

export function installCiReleaseRunners(
  release: RunnerSetConfig,
  buildkit: CiBuildkitConfig,
  provider: k8s.Provider,
  controller: ArcController,
  certManager: pulumi.Resource[],
): void {
  installRunnerSet(RELEASE_SET, release, provider, controller, [
    EDGE_PODS,
    ...installCiBuildkit(buildkit, release, provider, CI_RELEASE_PRIORITY_CLASS, certManager),
  ]);
}

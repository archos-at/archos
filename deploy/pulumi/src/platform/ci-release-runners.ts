import type * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import type { CiBuildkitConfig } from "../config/ci-buildkit";
import type { RunnerSetConfig } from "../config/ci-runners";
import { installCiBuildkit } from "./ci-buildkit";
import { ARC_RELEASE_NAMESPACE, installRunnerSet, type RunnerService, type RunnerSet } from "./ci-runners";
import { GATEWAY_NAME } from "./gateway";

export const CI_RELEASE_PRIORITY_CLASS = "ci-release";

// What a running job depends on is protected: a deploy runs on these runners and must not be able to remove them.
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
};

// A deploy's smoke check asks the cluster's own public address, which Cilium answers with these pods,
// and an address range in a NetworkPolicy never matches a pod.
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
  controller: pulumi.Resource,
  certManager: pulumi.Resource[],
): void {
  installRunnerSet(RELEASE_SET, release, provider, controller, [
    EDGE_PODS,
    ...installCiBuildkit(buildkit, release, provider, CI_RELEASE_PRIORITY_CLASS, certManager),
  ]);
}

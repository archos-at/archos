import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { cpuUtilizationTarget } from "../config/cpu-requests";
import type { CpuScaledTier } from "../config/resources";
import type { DeployConfig } from "../config";
import { NODE_GROUP_LABEL } from "../constants";

export function spreadAcrossNodes(
  matchLabels: pulumi.Input<{ [k: string]: string }>,
  required = false,
): k8s.types.input.core.v1.TopologySpreadConstraint[] {
  return [
    {
      maxSkew: 1,
      topologyKey: "kubernetes.io/hostname",
      whenUnsatisfiable: required ? "DoNotSchedule" : "ScheduleAnyway",
      labelSelector: { matchLabels },
    },
  ];
}

export function onNodeGroup(group: string | undefined): { nodeSelector?: { [k: string]: string } } {
  return group ? { nodeSelector: { [NODE_GROUP_LABEL]: group } } : {};
}

// IPAX cannot taint a node group: once the release machine exists, what a chart leaves unplaced goes to the app nodes.
export function offReleaseMachine(cfg: DeployConfig): { nodeSelector: { [k: string]: string } } | undefined {
  const group = cfg.ciReleaseRunners.enabled ? cfg.nodeGroups.app : undefined;
  return group ? { nodeSelector: { [NODE_GROUP_LABEL]: group } } : undefined;
}

export function installPdb(
  name: string,
  namespace: pulumi.Input<string>,
  provider: k8s.Provider,
  matchLabels: pulumi.Input<{ [k: string]: string }>,
  dependsOn: pulumi.Resource[] = [],
): k8s.policy.v1.PodDisruptionBudget {
  return new k8s.policy.v1.PodDisruptionBudget(
    name,
    {
      metadata: { name, namespace },
      spec: {
        maxUnavailable: 1,
        selector: { matchLabels },
      },
    },
    { provider, dependsOn },
  );
}

export function installCpuHpa(
  name: string,
  namespace: pulumi.Input<string>,
  provider: k8s.Provider,
  labels: pulumi.Input<{ [k: string]: string }>,
  deployment: k8s.apps.v1.Deployment,
  tier: CpuScaledTier,
): k8s.autoscaling.v2.HorizontalPodAutoscaler {
  return new k8s.autoscaling.v2.HorizontalPodAutoscaler(
    name,
    {
      metadata: { name, namespace, labels },
      spec: {
        scaleTargetRef: { apiVersion: "apps/v1", kind: "Deployment", name: deployment.metadata.name },
        minReplicas: tier.minReplicas,
        maxReplicas: tier.maxReplicas,
        metrics: [
          {
            type: "Resource",
            resource: {
              name: "cpu",
              target: { type: "Utilization", averageUtilization: cpuUtilizationTarget(tier.hpaCpuTargetPercent) },
            },
          },
        ],
      },
    },
    { provider, dependsOn: deployment },
  );
}

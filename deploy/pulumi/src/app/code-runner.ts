import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { pullPolicyFor } from "../config/images";
import { commonLabels } from "../platform/namespaces";
import { type RolloutProfile, gracefulShutdown, surgeRollout } from "../platform/rollout";
import { installPdb, onNodeGroup, spreadAcrossNodes } from "../platform/scheduling";
import { hardenedContainerSecurityContext } from "../platform/security";
import { installResourceScaledObject } from "./keda-scaling";
import { browserRendererEnv } from "./browser-renderer";
import { CHAT_TIER } from "./tier-names";
import { cpuUtilizationTarget, scaledCpuRequest } from "../config/cpu-requests";

type EnvVar = k8s.types.input.core.v1.EnvVar;

export const CODE_RUNNER = {
  name: "code-runner",
  port: 8080,
  uid: 1001,
  callers: [CHAT_TIER, "agent-worker", "frontend"] as const,
  workDir: "/run/code-runner/do",
  workDirSizeLimit: "1Gi",
  tmpSizeLimit: "64Mi",
  resources: {
    requests: { cpu: "250m", memory: "1536Mi" },
    limits: { cpu: "2", memory: "4Gi" },
  },
} as const;

export const LONGEST_RUN_SECONDS = 180;

export const CODE_RUNNER_ROLLOUT: RolloutProfile = {
  minReadySeconds: 10,
  progressDeadlineSeconds: 600,
  terminationGracePeriodSeconds: LONGEST_RUN_SECONDS + 20,
  endpointDrainSeconds: 5,
};

export function codeRunnerUrl(): string {
  return `http://${CODE_RUNNER.name}:${CODE_RUNNER.port}`;
}

export function codeRunnerEnv(url: pulumi.Input<string> | undefined): EnvVar[] {
  return url ? [{ name: "CODE_RUNNER_URL", value: url }] : [];
}

export interface CodeRunner {
  deployment: k8s.apps.v1.Deployment;
  service: k8s.core.v1.Service;
  pdb: k8s.policy.v1.PodDisruptionBudget;
  url: pulumi.Output<string>;
}

export function installCodeRunner(
  cfg: DeployConfig,
  provider: k8s.Provider,
  namespace: pulumi.Input<string>,
  dependsOn: pulumi.Resource[],
  imagePullSecrets: { name: string }[],
  browserAddr?: pulumi.Input<string>,
): CodeRunner {
  const { name, port, uid } = CODE_RUNNER;
  const labels = commonLabels(name);
  const image = cfg.codeRunner.image;
  const shutdown = gracefulShutdown(CODE_RUNNER_ROLLOUT);

  const deployment = new k8s.apps.v1.Deployment(
    name,
    {
      metadata: { name, namespace, labels },
      spec: {
        replicas: cfg.codeRunner.minReplicas,
        selector: { matchLabels: labels },
        ...surgeRollout(CODE_RUNNER_ROLLOUT),
        template: {
          metadata: { labels },
          spec: {
            enableServiceLinks: false, // see platform/security.ts — service-link env collisions
            automountServiceAccountToken: false,
            imagePullSecrets,
            terminationGracePeriodSeconds: shutdown.terminationGracePeriodSeconds,
            securityContext: { runAsNonRoot: true, runAsUser: uid, runAsGroup: uid, fsGroup: uid },
            topologySpreadConstraints: spreadAcrossNodes(labels),
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name,
                image,
                imagePullPolicy: pullPolicyFor(image),
                securityContext: { ...hardenedContainerSecurityContext(), readOnlyRootFilesystem: true },
                lifecycle: { preStop: { sleep: { seconds: CODE_RUNNER_ROLLOUT.endpointDrainSeconds } } },
                ports: [{ containerPort: port, name: "http" }],
                ...(browserAddr ? { env: browserRendererEnv(browserAddr) } : {}),
                resources: scaledCpuRequest(CODE_RUNNER.resources),
                readinessProbe: { httpGet: { path: "/health", port }, periodSeconds: 10 },
                livenessProbe: {
                  httpGet: { path: "/health", port },
                  initialDelaySeconds: 10,
                  periodSeconds: 20,
                  failureThreshold: 3,
                },
                volumeMounts: [
                  { name: "work", mountPath: CODE_RUNNER.workDir },
                  { name: "tmp", mountPath: "/tmp" },
                ],
              },
            ],
            volumes: [
              { name: "work", emptyDir: { medium: "Memory", sizeLimit: CODE_RUNNER.workDirSizeLimit } },
              { name: "tmp", emptyDir: { sizeLimit: CODE_RUNNER.tmpSizeLimit } },
            ],
          },
        },
      },
    },
    { provider, dependsOn, ignoreChanges: ["spec.replicas"] },
  );

  const service = new k8s.core.v1.Service(
    name,
    {
      metadata: { name, namespace, labels },
      spec: { selector: labels, ports: [{ port, targetPort: port, name: "http" }] },
    },
    { provider, dependsOn },
  );

  const pdb = installPdb(name, namespace, provider, labels, [deployment]);

  return { deployment, service, pdb, url: pulumi.output(codeRunnerUrl()) };
}

export function installCodeRunnerScaling(
  cfg: DeployConfig,
  provider: k8s.Provider,
  namespace: pulumi.Input<string>,
  runner: CodeRunner,
  dependsOn: pulumi.Resource[],
): k8s.apiextensions.CustomResource {
  const { name } = CODE_RUNNER;
  const { minReplicas, maxReplicas, cpuTargetPercent } = cfg.codeRunner;
  return installResourceScaledObject({
    name,
    namespace,
    provider,
    labels: commonLabels(name),
    deployment: runner.deployment,
    minReplicas,
    maxReplicas,
    // CPU only. workerd keeps a finished run's memory until the slot is recycled, and an idle
    // pod already holds about 1.15 GiB (four slots with the Typst files), so a memory trigger
    // reads every pod as busy and pins the autoscaler at maxReplicas (2026-11-20).
    triggers: [
      { type: "cpu", metricType: "Utilization", metadata: { value: String(cpuUtilizationTarget(cpuTargetPercent)) } },
    ],
    dependsOn,
  });
}

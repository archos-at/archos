import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { CI_IMAGE_MIRROR_NODE_PORT, type CiRunnersConfig, type RunnerSetConfig } from "../config/ci-runners";
import { NODE_GROUP_LABEL, HELM_RELEASE_TIMEOUT_SECONDS } from "../constants";
import { scaledCpuRequest } from "../config/cpu-requests";
import { cpuMillicores } from "../config/resources";
import { onNodeGroup } from "./scheduling";

export const ARC_CHART_VERSION = "0.15.0";
const ARC_CHARTS = "oci://ghcr.io/actions/actions-runner-controller-charts";

export const ARC_SYSTEM_NAMESPACE = "arc-systems";
export const ARC_RUNNERS_NAMESPACE = "arc-runners";
export const ARC_RELEASE_NAMESPACE = "arc-release";
const CONTROLLER_RELEASE = "arc";
const GITHUB_APP_SECRET = "arc-github-app";
export const RUNNER_PRIORITY_CLASS = "ci-runner";
const RUNNER_UID = 1001;
const SCRATCH_REQUEST = "5Gi";
const SCRATCH_DIRS = [
  ["work", "/home/runner/_work"],
  ["cache", "/home/runner/.cache"],
  ["npm", "/home/runner/.npm"],
  ["tmp", "/tmp"],
] as const;

export const CLUSTER_PRIVATE_RANGES = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "169.254.0.0/16",
  "127.0.0.0/8",
];

export interface ClusterTarget {
  namespace: string;
  podLabels: Record<string, string>;
  port: number;
}

export interface RunnerService {
  resources: pulumi.Resource[];
  target?: ClusterTarget;
  beforeRun?: string;
}

export interface RunnerFiles {
  resourceName: string;
  name: string;
  data: Record<string, string>;
  env: { name: string; value: string }[];
  mounts: { mountPath: string; subPath?: string }[];
}

export interface RunnerSet {
  namespace: string;
  resourceNames: { isolation: string; githubApp: string; scaleSet: string; priorityClass: string };
  priorityClass: { name: string; value: number };
  podAnnotations?: Record<string, string>;
  protect?: boolean;
  files?: RunnerFiles;
}

export const PULL_REQUEST_SET: RunnerSet = {
  namespace: ARC_RUNNERS_NAMESPACE,
  resourceNames: {
    isolation: "arc-runners-isolation",
    githubApp: GITHUB_APP_SECRET,
    scaleSet: "arc-scale-set",
    priorityClass: RUNNER_PRIORITY_CLASS,
  },
  priorityClass: { name: RUNNER_PRIORITY_CLASS, value: -100 },
};

export interface ArcController {
  release: pulumi.Resource;
  nodeGroup?: string;
}

// The controller and its listeners hold the GitHub App key, so they stay off the nodes that run pull request code.
export function installArcController(provider: k8s.Provider, protect: boolean, nodeGroup?: string): ArcController {
  const systemNs = namespace(ARC_SYSTEM_NAMESPACE, provider, protect);
  const release = new k8s.helm.v3.Release(
    "arc-controller",
    {
      name: CONTROLLER_RELEASE,
      chart: `${ARC_CHARTS}/gha-runner-scale-set-controller`,
      version: ARC_CHART_VERSION,
      timeout: HELM_RELEASE_TIMEOUT_SECONDS,
      namespace: ARC_SYSTEM_NAMESPACE,
      values: {
        resources: scaledCpuRequest({ requests: { cpu: "50m", memory: "128Mi" }, limits: { cpu: "2", memory: "512Mi" } }),
        flags: { ephemeralRunnerMaxConcurrentReconciles: 16, k8sClientRateLimiterQPS: 50, k8sClientRateLimiterBurst: 100 },
        ...onNodeGroup(nodeGroup),
      },
    },
    { provider, dependsOn: [systemNs], protect },
  );
  return { release, nodeGroup };
}

export function installRunnerSet(
  set: RunnerSet,
  runners: RunnerSetConfig,
  provider: k8s.Provider,
  controller: ArcController,
  services: RunnerService[] = [],
): void {
  const { namespace: name, resourceNames, protect } = set;
  const runnersNs = namespace(name, provider, protect);
  installRunnerIsolation(set, provider, runnersNs, services.flatMap((s) => s.target ?? []));
  const priorityClass = installPriorityClass(set, provider);

  // Not protected: a new key replaces the Secret, and protect refuses a replacement.
  const githubApp = new k8s.core.v1.Secret(
    resourceNames.githubApp,
    {
      metadata: { name: GITHUB_APP_SECRET, namespace: name },
      stringData: {
        github_app_id: runners.githubApp.appId,
        github_app_installation_id: runners.githubApp.installationId,
        github_app_private_key: runners.githubApp.privateKey,
      },
    },
    { provider, dependsOn: [runnersNs] },
  );

  const files =
    set.files &&
    new k8s.core.v1.ConfigMap(
      set.files.resourceName,
      { metadata: { name: set.files.name, namespace: name }, data: set.files.data },
      { provider, dependsOn: [runnersNs], protect },
    );

  new k8s.helm.v3.Release(
    resourceNames.scaleSet,
    {
      name: runners.scaleSetName,
      chart: `${ARC_CHARTS}/gha-runner-scale-set`,
      version: ARC_CHART_VERSION,
      timeout: HELM_RELEASE_TIMEOUT_SECONDS,
      namespace: name,
      values: scaleSetValues(runners, githubApp.metadata.name, services, set, controller.nodeGroup),
    },
    {
      provider,
      dependsOn: [controller.release, githubApp, priorityClass, ...(files ? [files] : []), ...services.flatMap((s) => s.resources)],
      protect,
    },
  );
}

export function scaleSetValues(
  runners: RunnerSetConfig,
  githubAppSecret: pulumi.Input<string>,
  services: RunnerService[] = [],
  set: RunnerSet = PULL_REQUEST_SET,
  listenerNodeGroup?: string,
): Record<string, unknown> {
  return {
    githubConfigUrl: runners.githubConfigUrl,
    githubConfigSecret: githubAppSecret,
    runnerScaleSetName: runners.scaleSetName,
    ...(runners.runnerGroup ? { runnerGroup: runners.runnerGroup } : {}),
    minRunners: runners.minRunners,
    maxRunners: runners.maxRunners,
    controllerServiceAccount: { namespace: ARC_SYSTEM_NAMESPACE, name: `${CONTROLLER_RELEASE}-gha-rs-controller` },
    template: {
      ...(set.podAnnotations ? { metadata: { annotations: set.podAnnotations } } : {}),
      spec: runnerPodSpec(runners, services, set),
    },
    ...listenerPlacement(listenerNodeGroup),
  };
}

// A template replaces the listener pod's node selector and grace period, so both are repeated here.
function listenerPlacement(nodeGroup: string | undefined): Record<string, unknown> {
  if (!nodeGroup) return {};
  const nodeSelector = { "kubernetes.io/os": "linux", ...onNodeGroup(nodeGroup).nodeSelector };
  return {
    listenerTemplate: { spec: { nodeSelector, terminationGracePeriodSeconds: 60, containers: [{ name: "listener" }] } },
  };
}

function runnerPodSpec(runners: RunnerSetConfig, services: RunnerService[], set: RunnerSet): Record<string, unknown> {
  const { requests, limits } = runners.resources;
  const cores = String(wholeCores(limits.cpu));
  const diskRequest: Record<string, string> = runners.scratch.onNodeDisk ? { "ephemeral-storage": SCRATCH_REQUEST } : {};
  return {
    automountServiceAccountToken: false,
    priorityClassName: set.priorityClass.name,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: RUNNER_UID,
      runAsGroup: RUNNER_UID,
      fsGroup: RUNNER_UID,
      seccompProfile: { type: "RuntimeDefault" },
    },
    ...runnerPlacement(runners),
    volumes: [
      { name: "shm", emptyDir: { medium: "Memory", sizeLimit: "1Gi" } },
      { name: "scratch", ...scratchVolume(runners.scratch) },
      ...(set.files ? [{ name: "files", configMap: { name: set.files.name } }] : []),
    ],
    containers: [
      {
        name: "runner",
        image: runnerImage(runners),
        command: runnerCommand(services.flatMap((s) => s.beforeRun ?? [])),
        env: [
          { name: "PYTEST_XDIST_AUTO_NUM_WORKERS", value: cores },
          { name: "RLS_CHECK_WORKERS", value: cores },
          { name: "HOSTNAME", value: "0.0.0.0" },
          ...(set.files?.env ?? []),
        ],
        resources: scaledCpuRequest({ requests: { ...requests, ...diskRequest }, limits }),
        securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
        volumeMounts: [
          { name: "shm", mountPath: "/dev/shm" },
          ...SCRATCH_DIRS.map(([subPath, mountPath]) => ({ name: "scratch", mountPath, subPath })),
          ...(set.files?.mounts ?? []).map((mount) => ({ name: "files", readOnly: true, ...mount })),
        ],
      },
    ],
  };
}

function runnerImage(runners: RunnerSetConfig & { cache?: CiRunnersConfig["cache"] }): string {
  if (!runners.cache?.imageMirror) return runners.image;
  return runners.image.replace(/^ghcr\.io\//, `localhost:${CI_IMAGE_MIRROR_NODE_PORT}/`);
}

function runnerCommand(beforeRun: string[]): string[] {
  const run = ["eatmydata", "/home/runner/run.sh"];
  if (beforeRun.length === 0) return run;
  return ["bash", "-ceu", [...beforeRun, `exec ${run.join(" ")}`].join("\n")];
}

function runnerPlacement(runners: RunnerSetConfig): Record<string, unknown> {
  const labelSelector = { matchLabels: { "actions.github.com/scale-set-name": runners.scaleSetName } };
  const topologyKey = "kubernetes.io/hostname";
  if (!runners.nodeGroup) {
    return { topologySpreadConstraints: [{ maxSkew: 1, topologyKey, whenUnsatisfiable: "ScheduleAnyway", labelSelector }] };
  }
  const fillFullestNodeFirst = [{ weight: 100, podAffinityTerm: { topologyKey, labelSelector } }];
  return {
    nodeSelector: { [NODE_GROUP_LABEL]: runners.nodeGroup },
    affinity: { podAffinity: { preferredDuringSchedulingIgnoredDuringExecution: fillFullestNodeFirst } },
  };
}

function scratchVolume(scratch: RunnerSetConfig["scratch"]): Record<string, unknown> {
  if (scratch.onNodeDisk) return { emptyDir: { sizeLimit: scratch.size } };
  return {
    ephemeral: {
      volumeClaimTemplate: {
        spec: {
          accessModes: ["ReadWriteOnce"],
          storageClassName: scratch.storageClass,
          resources: { requests: { storage: scratch.size } },
        },
      },
    },
  };
}

export function wholeCores(cpu: string): number {
  const millicores = cpuMillicores(cpu);
  if (!Number.isFinite(millicores) || millicores <= 0) {
    throw new Error(`A runner's CPU limit (grid-oib:ciRunnersLimitsCpu, ciReleaseRunnersLimitsCpu) is not a CPU quantity: "${cpu}"`);
  }
  return Math.max(1, Math.floor(millicores / 1000));
}

function installPriorityClass(set: RunnerSet, provider: k8s.Provider): k8s.scheduling.v1.PriorityClass {
  return new k8s.scheduling.v1.PriorityClass(
    set.resourceNames.priorityClass,
    {
      metadata: { name: set.priorityClass.name },
      value: set.priorityClass.value,
      preemptionPolicy: "Never",
      globalDefault: false,
    },
    { provider },
  );
}

function namespace(name: string, provider: k8s.Provider, protect = false): k8s.core.v1.Namespace {
  return new k8s.core.v1.Namespace(
    `${name}-ns`,
    {
      metadata: {
        name,
        labels: {
          "app.kubernetes.io/part-of": "ci-runners",
          "pod-security.kubernetes.io/enforce": "baseline",
        },
      },
    },
    { provider, protect },
  );
}

function installRunnerIsolation(set: RunnerSet, provider: k8s.Provider, runnersNs: k8s.core.v1.Namespace, targets: ClusterTarget[]): void {
  new k8s.networking.v1.NetworkPolicy(
    set.resourceNames.isolation,
    {
      metadata: { name: "runner-isolation", namespace: set.namespace },
      spec: {
        podSelector: {},
        policyTypes: ["Ingress", "Egress"],
        ingress: [],
        egress: [
          {
            to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
            ports: [
              { protocol: "UDP", port: 53 },
              { protocol: "TCP", port: 53 },
            ],
          },
          { to: [{ ipBlock: { cidr: "0.0.0.0/0", except: CLUSTER_PRIVATE_RANGES } }] },
          ...targets.map((target) => ({
            to: [
              {
                namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": target.namespace } },
                podSelector: { matchLabels: target.podLabels },
              },
            ],
            ports: [{ protocol: "TCP", port: target.port }],
          })),
        ],
      },
    },
    { provider, dependsOn: [runnersNs], protect: set.protect },
  );
}

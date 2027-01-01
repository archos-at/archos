import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { CI_IMAGE_MIRROR_NODE_PORT, type CiRunnersConfig } from "../config/ci-runners";
import { NODE_GROUP_LABEL, HELM_RELEASE_TIMEOUT_SECONDS } from "../constants";
import { scaledCpuRequest } from "../config/cpu-requests";
import { cpuMillicores } from "../config/resources";

export const ARC_CHART_VERSION = "0.15.0";
const ARC_CHARTS = "oci://ghcr.io/actions/actions-runner-controller-charts";

export const ARC_SYSTEM_NAMESPACE = "arc-systems";
export const ARC_RUNNERS_NAMESPACE = "arc-runners";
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

export function installCiRunners(runners: CiRunnersConfig, provider: k8s.Provider, services: RunnerService[] = []): void {
  const systemNs = namespace(ARC_SYSTEM_NAMESPACE, provider);
  const runnersNs = namespace(ARC_RUNNERS_NAMESPACE, provider);
  installRunnerIsolation(provider, runnersNs, services.flatMap((s) => s.target ?? []));
  const priorityClass = installPriorityClass(provider);

  const controller = new k8s.helm.v3.Release(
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
      },
    },
    { provider, dependsOn: [systemNs] },
  );

  const githubApp = new k8s.core.v1.Secret(
    GITHUB_APP_SECRET,
    {
      metadata: { name: GITHUB_APP_SECRET, namespace: ARC_RUNNERS_NAMESPACE },
      stringData: {
        github_app_id: runners.githubApp.appId,
        github_app_installation_id: runners.githubApp.installationId,
        github_app_private_key: runners.githubApp.privateKey,
      },
    },
    { provider, dependsOn: [runnersNs] },
  );

  new k8s.helm.v3.Release(
    "arc-scale-set",
    {
      name: runners.scaleSetName,
      chart: `${ARC_CHARTS}/gha-runner-scale-set`,
      version: ARC_CHART_VERSION,
      timeout: HELM_RELEASE_TIMEOUT_SECONDS,
      namespace: ARC_RUNNERS_NAMESPACE,
      values: scaleSetValues(runners, githubApp.metadata.name, services),
    },
    { provider, dependsOn: [controller, githubApp, priorityClass, ...services.flatMap((s) => s.resources)] },
  );
}

export function scaleSetValues(
  runners: CiRunnersConfig,
  githubAppSecret: pulumi.Input<string>,
  services: RunnerService[] = [],
): Record<string, unknown> {
  return {
    githubConfigUrl: runners.githubConfigUrl,
    githubConfigSecret: githubAppSecret,
    runnerScaleSetName: runners.scaleSetName,
    minRunners: runners.minRunners,
    maxRunners: runners.maxRunners,
    controllerServiceAccount: { namespace: ARC_SYSTEM_NAMESPACE, name: `${CONTROLLER_RELEASE}-gha-rs-controller` },
    template: { spec: runnerPodSpec(runners, services) },
  };
}

function runnerPodSpec(runners: CiRunnersConfig, services: RunnerService[]): Record<string, unknown> {
  const { requests, limits } = runners.resources;
  const cores = String(wholeCores(limits.cpu));
  const diskRequest: Record<string, string> = runners.scratch.onNodeDisk ? { "ephemeral-storage": SCRATCH_REQUEST } : {};
  return {
    automountServiceAccountToken: false,
    priorityClassName: RUNNER_PRIORITY_CLASS,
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
        ],
        resources: scaledCpuRequest({ requests: { ...requests, ...diskRequest }, limits }),
        securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
        volumeMounts: [
          { name: "shm", mountPath: "/dev/shm" },
          ...SCRATCH_DIRS.map(([subPath, mountPath]) => ({ name: "scratch", mountPath, subPath })),
        ],
      },
    ],
  };
}

function runnerImage(runners: CiRunnersConfig): string {
  if (!runners.cache.imageMirror) return runners.image;
  return runners.image.replace(/^ghcr\.io\//, `localhost:${CI_IMAGE_MIRROR_NODE_PORT}/`);
}

function runnerCommand(beforeRun: string[]): string[] {
  const run = ["eatmydata", "/home/runner/run.sh"];
  if (beforeRun.length === 0) return run;
  return ["bash", "-ceu", [...beforeRun, `exec ${run.join(" ")}`].join("\n")];
}

function runnerPlacement(runners: CiRunnersConfig): Record<string, unknown> {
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

function scratchVolume(scratch: CiRunnersConfig["scratch"]): Record<string, unknown> {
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
    throw new Error(`grid-oib:ciRunnersLimitsCpu is not a CPU quantity: "${cpu}"`);
  }
  return Math.max(1, Math.floor(millicores / 1000));
}

function installPriorityClass(provider: k8s.Provider): k8s.scheduling.v1.PriorityClass {
  return new k8s.scheduling.v1.PriorityClass(
    RUNNER_PRIORITY_CLASS,
    {
      metadata: { name: RUNNER_PRIORITY_CLASS },
      value: -100,
      preemptionPolicy: "Never",
      globalDefault: false,
    },
    { provider },
  );
}

function namespace(name: string, provider: k8s.Provider): k8s.core.v1.Namespace {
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
    { provider },
  );
}

function installRunnerIsolation(provider: k8s.Provider, runnersNs: k8s.core.v1.Namespace, targets: ClusterTarget[]): void {
  new k8s.networking.v1.NetworkPolicy(
    "arc-runners-isolation",
    {
      metadata: { name: "runner-isolation", namespace: ARC_RUNNERS_NAMESPACE },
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
    { provider, dependsOn: [runnersNs] },
  );
}

import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { CI_IMAGE_MIRROR_NODE_PORT, type CiRunnersConfig } from "../config/ci-runners";
import { scaledCpuRequest } from "../config/cpu-requests";
import { NODE_GROUP_LABEL } from "../constants";
import { ARC_RUNNERS_NAMESPACE, CLUSTER_PRIVATE_RANGES, type RunnerService } from "./ci-runners";

export const CI_CACHE_NAMESPACE = "ci-cache";
export const ACTIONS_CACHE_IMAGE =
  "ghcr.io/falcondev-oss/github-actions-cache-server:10.1.0@sha256:253dcbca38217f6948d1ec2493e8ad8a1744255a7770e54fc896a2aeb3bf4077";
export const IMAGE_MIRROR_IMAGE =
  "docker.io/library/registry:3.1.5@sha256:b16f50434f3fc0f545c4b340b166b0d80f229c027859729bff1407396d006586";

const ACTIONS_CACHE = "actions-cache";
const IMAGE_MIRROR = "runner-image-mirror";
const ACTIONS_CACHE_PORT = 3000;
const IMAGE_MIRROR_PORT = 5000;
const CACHE_UID = 65532;
const IMAGE_MIRROR_VOLUME = "30Gi";
export const ACTIONS_CACHE_URL = `http://${ACTIONS_CACHE}.${CI_CACHE_NAMESPACE}.svc.cluster.local:${ACTIONS_CACHE_PORT}`;

export function actionsCacheSetup(url: string = ACTIONS_CACHE_URL, workerDll = "/home/runner/bin/Runner.Worker.dll"): string {
  return `if curl -fsS -o /dev/null --max-time 3 --retry 3 --retry-connrefused --retry-delay 1 ${url}/health && python3 -I - ${workerDll} <<'PATCH'
import os, shutil, sys

path = sys.argv[1]
name = "ACTIONS_RESULTS_URL".encode("utf-16-le")
body = open(path, "rb").read()
if body.count(name) != 1:
    sys.exit(f"ci-cache: expected {path} to set ACTIONS_RESULTS_URL once, found {body.count(name)}")
patched = path + ".patched"
with open(patched, "wb") as out:
    out.write(body.replace(name, "ACTIONS_RESULTS_ORL".encode("utf-16-le")))
shutil.copymode(path, patched)
os.replace(patched, path)
PATCH
then
export ACTIONS_RESULTS_URL=${url}/
else
echo "ci-cache: not using ${url}, so this job uses GitHub's cache" >&2
fi`;
}

export function installCiCache(runners: CiRunnersConfig, provider: k8s.Provider): RunnerService[] {
  const { cache } = runners;
  if (!cache.enabled && !cache.imageMirror) return [];
  const namespace = new k8s.core.v1.Namespace(
    `${CI_CACHE_NAMESPACE}-ns`,
    {
      metadata: {
        name: CI_CACHE_NAMESPACE,
        labels: { "app.kubernetes.io/part-of": "ci-runners", "pod-security.kubernetes.io/enforce": "restricted" },
      },
    },
    { provider },
  );
  const install = { runners, provider, namespace };
  const services: RunnerService[] = [];
  if (cache.enabled) services.push(installActionsCache(install));
  if (cache.imageMirror) services.push(installImageMirror(install));
  return services;
}

interface Install {
  runners: CiRunnersConfig;
  provider: k8s.Provider;
  namespace: k8s.core.v1.Namespace;
}

function installActionsCache(install: Install): RunnerService {
  const port = { protocol: "TCP", port: ACTIONS_CACHE_PORT };
  const policy = networkPolicy(install, ACTIONS_CACHE, {
    policyTypes: ["Ingress", "Egress"],
    ingress: [
      { from: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": ARC_RUNNERS_NAMESPACE } } }], ports: [port] },
    ],
  });
  const deployment = singletonWithVolume(install, {
    name: ACTIONS_CACHE,
    image: ACTIONS_CACHE_IMAGE,
    volume: { size: install.runners.cache.size, mountPath: "/data" },
    port: ACTIONS_CACHE_PORT,
    healthPath: "/health",
    resources: { requests: { cpu: "100m", memory: "256Mi" }, limits: { cpu: "4", memory: "2Gi" } },
    env: {
      API_BASE_URL: ACTIONS_CACHE_URL,
      STORAGE_FILESYSTEM_PATH: "/data/cache",
      DB_SQLITE_PATH: "/data/sqlite.db",
      CACHE_CLEANUP_OLDER_THAN_DAYS: "7",
    },
    dependsOn: [policy],
  });
  const service = new k8s.core.v1.Service(
    ACTIONS_CACHE,
    {
      metadata: { name: ACTIONS_CACHE, namespace: CI_CACHE_NAMESPACE },
      spec: { selector: podLabels(ACTIONS_CACHE), ports: [{ port: ACTIONS_CACHE_PORT, targetPort: "http" }] },
    },
    { provider: install.provider, dependsOn: [install.namespace] },
  );
  return {
    resources: [deployment, service],
    target: { namespace: CI_CACHE_NAMESPACE, podLabels: podLabels(ACTIONS_CACHE), port: ACTIONS_CACHE_PORT },
    beforeRun: actionsCacheSetup(),
  };
}

function installImageMirror(install: Install): RunnerService {
  const policy = networkPolicy(install, IMAGE_MIRROR, { policyTypes: ["Egress"] });
  const deployment = singletonWithVolume(install, {
    name: IMAGE_MIRROR,
    image: IMAGE_MIRROR_IMAGE,
    volume: { size: IMAGE_MIRROR_VOLUME, mountPath: "/var/lib/registry" },
    port: IMAGE_MIRROR_PORT,
    healthPath: "/v2/",
    resources: { requests: { cpu: "50m", memory: "128Mi" }, limits: { cpu: "4", memory: "2Gi" } },
    env: {
      REGISTRY_PROXY_REMOTEURL: "https://ghcr.io",
      REGISTRY_PROXY_TTL: "720h",
      REGISTRY_LOG_LEVEL: "warn",
      REGISTRY_LOG_ACCESSLOG_DISABLED: "true",
      OTEL_TRACES_EXPORTER: "none",
    },
    dependsOn: [policy],
  });
  const service = new k8s.core.v1.Service(
    IMAGE_MIRROR,
    {
      metadata: { name: IMAGE_MIRROR, namespace: CI_CACHE_NAMESPACE },
      spec: {
        type: "NodePort",
        selector: podLabels(IMAGE_MIRROR),
        ports: [{ port: IMAGE_MIRROR_PORT, targetPort: "http", nodePort: CI_IMAGE_MIRROR_NODE_PORT }],
      },
    },
    { provider: install.provider, dependsOn: [install.namespace] },
  );
  return { resources: [deployment, service] };
}

function podLabels(name: string): Record<string, string> {
  return { "app.kubernetes.io/name": name };
}

function networkPolicy(
  install: Install,
  name: string,
  rules: { policyTypes: string[]; ingress?: k8s.types.input.networking.v1.NetworkPolicyIngressRule[] },
): k8s.networking.v1.NetworkPolicy {
  return new k8s.networking.v1.NetworkPolicy(
    `${name}-isolation`,
    {
      metadata: { name: `${name}-isolation`, namespace: CI_CACHE_NAMESPACE },
      spec: {
        podSelector: { matchLabels: podLabels(name) },
        ...rules,
        egress: [
          {
            to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
            ports: [
              { protocol: "UDP", port: 53 },
              { protocol: "TCP", port: 53 },
            ],
          },
          { to: [{ ipBlock: { cidr: "0.0.0.0/0", except: CLUSTER_PRIVATE_RANGES } }], ports: [{ protocol: "TCP", port: 443 }] },
        ],
      },
    },
    { provider: install.provider, dependsOn: [install.namespace] },
  );
}

interface Singleton {
  name: string;
  image: string;
  volume: { size: string; mountPath: string };
  port: number;
  healthPath: string;
  resources: { requests: { cpu: string; memory: string }; limits: { cpu: string; memory: string } };
  env: Record<string, string>;
  dependsOn: pulumi.Resource[];
}

function singletonWithVolume(install: Install, app: Singleton): k8s.apps.v1.Deployment {
  const { runners, provider, namespace } = install;
  const claim = new k8s.core.v1.PersistentVolumeClaim(
    `${app.name}-data`,
    {
      metadata: { name: `${app.name}-data`, namespace: CI_CACHE_NAMESPACE },
      spec: {
        accessModes: ["ReadWriteOnce"],
        storageClassName: runners.cache.storageClass,
        resources: { requests: { storage: app.volume.size } },
      },
    },
    { provider, dependsOn: [namespace] },
  );
  return new k8s.apps.v1.Deployment(
    app.name,
    {
      metadata: { name: app.name, namespace: CI_CACHE_NAMESPACE },
      spec: {
        replicas: 1,
        strategy: { type: "Recreate" },
        minReadySeconds: 5,
        selector: { matchLabels: podLabels(app.name) },
        template: {
          metadata: { labels: podLabels(app.name) },
          spec: {
            automountServiceAccountToken: false,
            enableServiceLinks: false,
            terminationGracePeriodSeconds: 30,
            ...(runners.nodeGroup ? { nodeSelector: { [NODE_GROUP_LABEL]: runners.nodeGroup } } : {}),
            securityContext: {
              runAsNonRoot: true,
              runAsUser: CACHE_UID,
              runAsGroup: CACHE_UID,
              fsGroup: CACHE_UID,
              seccompProfile: { type: "RuntimeDefault" },
            },
            containers: [
              {
                name: app.name,
                image: app.image,
                env: Object.entries(app.env).map(([name, value]) => ({ name, value })),
                ports: [{ name: "http", containerPort: app.port }],
                readinessProbe: { httpGet: { path: app.healthPath, port: "http" }, periodSeconds: 5 },
                resources: scaledCpuRequest(app.resources),
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: true,
                  capabilities: { drop: ["ALL"] },
                },
                volumeMounts: [{ name: "data", mountPath: app.volume.mountPath }],
              },
            ],
            volumes: [{ name: "data", persistentVolumeClaim: { claimName: claim.metadata.name } }],
          },
        },
      },
    },
    { provider, dependsOn: app.dependsOn },
  );
}

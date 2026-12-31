import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type { CiBuildkitConfig } from "../config/ci-buildkit";
import type { CiRunnersConfig } from "../config/ci-runners";
import { scaledCpuRequest } from "../config/cpu-requests";
import { NODE_GROUP_LABEL } from "../constants";
import { ARC_RUNNERS_NAMESPACE, CLUSTER_PRIVATE_RANGES, type RunnerService } from "./ci-runners";

export const CI_BUILDKIT_NAMESPACE = "ci-buildkit";
export const BUILDKIT_PORT = 1234;
export const BUILDKIT_IMAGE =
  "docker.io/moby/buildkit:v0.35.2-rootless@sha256:0d706fe3ed5604c894881c3c2b15a15f786f90520c3e40d3954b93c03db52585";

const BUILDKITD = "buildkitd";
const BUILDKIT_UID = 1000;
const SOCKET = "/run/user/1000/buildkit/buildkitd.sock";
const STATE_DIR = "/home/user/.local/share/buildkit";
const CERTIFICATE_UNCHANGED_SINCE_START = `[ ! /certs/tls.crt -nt ${SOCKET} ]`;
const SERVER_TLS_SECRET = "buildkitd-tls";
const CLIENT_TLS_SECRET = "buildkit-client-tls";
const LABELS = { "app.kubernetes.io/name": BUILDKITD };
const RESOURCES = { requests: { cpu: "4", memory: "16Gi" }, limits: { cpu: "30", memory: "96Gi" } };

export function installCiBuildkit(
  buildkit: CiBuildkitConfig,
  runners: CiRunnersConfig,
  provider: k8s.Provider,
  dependsOn: pulumi.Resource[] = [],
): RunnerService[] {
  if (!buildkit.enabled) return [];

  const namespace = new k8s.core.v1.Namespace(
    `${CI_BUILDKIT_NAMESPACE}-ns`,
    {
      metadata: {
        name: CI_BUILDKIT_NAMESPACE,
        labels: { "app.kubernetes.io/part-of": "ci-runners", "pod-security.kubernetes.io/enforce": "privileged" },
      },
    },
    { provider },
  );
  const install = { provider, namespace };
  const policy = installIsolation(install, runners.scaleSetName);
  const serverTls = installCertificates(install, dependsOn);
  const config = installConfig(install, buildkit);
  const priority = installPriorityClass(provider);

  const service = new k8s.core.v1.Service(
    BUILDKITD,
    {
      metadata: { name: BUILDKITD, namespace: CI_BUILDKIT_NAMESPACE },
      spec: { selector: LABELS, ports: [{ port: BUILDKIT_PORT, targetPort: "grpc" }] },
    },
    { provider, dependsOn: [namespace] },
  );

  const daemon = new k8s.apps.v1.StatefulSet(
    BUILDKITD,
    {
      metadata: { name: BUILDKITD, namespace: CI_BUILDKIT_NAMESPACE },
      spec: {
        serviceName: BUILDKITD,
        replicas: 1,
        minReadySeconds: 5,
        selector: { matchLabels: LABELS },
        template: {
          metadata: {
            labels: LABELS,
            annotations: { "cluster-autoscaler.kubernetes.io/safe-to-evict": "false" },
          },
          spec: {
            ...daemonPlacement(runners),
            automountServiceAccountToken: false,
            enableServiceLinks: false,
            priorityClassName: priority.metadata.name,
            terminationGracePeriodSeconds: 600,
            securityContext: {
              runAsNonRoot: true,
              runAsUser: BUILDKIT_UID,
              runAsGroup: BUILDKIT_UID,
              fsGroup: BUILDKIT_UID,
            },
            containers: [daemonContainer()],
            volumes: [
              { name: "config", configMap: { name: config.metadata.name } },
              { name: "tls", secret: { secretName: SERVER_TLS_SECRET, defaultMode: 0o440 } },
            ],
          },
        },
        volumeClaimTemplates: [
          {
            metadata: { name: "cache", labels: { "velero.io/exclude-from-backup": "true" } },
            spec: {
              accessModes: ["ReadWriteOnce"],
              storageClassName: buildkit.storageClass,
              resources: { requests: { storage: `${buildkit.cacheSizeGi}Gi` } },
            },
          },
        ],
      },
    },
    { provider, dependsOn: [namespace, policy, serverTls] },
  );

  return [
    {
      resources: [daemon, service],
      target: { namespace: CI_BUILDKIT_NAMESPACE, podLabels: LABELS, port: BUILDKIT_PORT },
    },
  ];
}

interface Install {
  provider: k8s.Provider;
  namespace: k8s.core.v1.Namespace;
}

function daemonContainer(): k8s.types.input.core.v1.Container {
  const probe = ["buildctl", "debug", "workers"];
  return {
    name: BUILDKITD,
    image: BUILDKIT_IMAGE,
    args: ["--oci-worker-no-process-sandbox", "--config=/etc/buildkit/buildkitd.toml"],
    ports: [{ name: "grpc", containerPort: BUILDKIT_PORT }],
    securityContext: {
      seccompProfile: { type: "Unconfined" },
      appArmorProfile: { type: "Unconfined" },
      allowPrivilegeEscalation: true,
      capabilities: { drop: ["ALL"], add: ["SETUID", "SETGID"] },
    },
    resources: scaledCpuRequest(RESOURCES),
    readinessProbe: { exec: { command: probe }, periodSeconds: 10, timeoutSeconds: 10 },
    livenessProbe: {
      exec: { command: ["sh", "-c", `${probe.join(" ")} >/dev/null && ${CERTIFICATE_UNCHANGED_SINCE_START}`] },
      initialDelaySeconds: 10,
      periodSeconds: 60,
      timeoutSeconds: 30,
    },
    volumeMounts: [
      { name: "cache", mountPath: STATE_DIR },
      { name: "config", mountPath: "/etc/buildkit", readOnly: true },
      { name: "tls", mountPath: "/certs", readOnly: true },
    ],
  };
}

// Required anti-affinity also keeps runner pods, which run pull-request code, off the builder's node.
function daemonPlacement(runners: CiRunnersConfig): Record<string, unknown> {
  return {
    nodeSelector: { [NODE_GROUP_LABEL]: runners.nodeGroup },
    affinity: {
      podAntiAffinity: {
        requiredDuringSchedulingIgnoredDuringExecution: [
          {
            topologyKey: "kubernetes.io/hostname",
            namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": ARC_RUNNERS_NAMESPACE } },
            labelSelector: { matchLabels: { "actions.github.com/scale-set-name": runners.scaleSetName } },
          },
        ],
      },
    },
  };
}

export function buildkitdToml(cacheSizeGi: number): string {
  return `[grpc]
  address = ["unix://${SOCKET}", "tcp://0.0.0.0:${BUILDKIT_PORT}"]
  [grpc.tls]
    cert = "/certs/tls.crt"
    key = "/certs/tls.key"
    ca = "/certs/ca.crt"

[worker.oci]
  gc = true
  max-parallelism = 16
  # The default policy drops cache mounts over 512 MB, Turbopack's among them.
  [[worker.oci.gcpolicy]]
    all = true
    reservedSpace = "${Math.floor(cacheSizeGi * 0.4)}GiB"
    maxUsedSpace = "${Math.floor(cacheSizeGi * 0.8)}GiB"
`;
}

function installConfig(install: Install, buildkit: CiBuildkitConfig): k8s.core.v1.ConfigMap {
  return new k8s.core.v1.ConfigMap(
    `${BUILDKITD}-config`,
    {
      metadata: { namespace: CI_BUILDKIT_NAMESPACE },
      data: { "buildkitd.toml": buildkitdToml(buildkit.cacheSizeGi) },
    },
    { provider: install.provider, dependsOn: [install.namespace] },
  );
}

function installIsolation(install: Install, scaleSetName: string): k8s.networking.v1.NetworkPolicy {
  return new k8s.networking.v1.NetworkPolicy(
    `${BUILDKITD}-isolation`,
    {
      metadata: { name: `${BUILDKITD}-isolation`, namespace: CI_BUILDKIT_NAMESPACE },
      spec: {
        podSelector: {},
        policyTypes: ["Ingress", "Egress"],
        ingress: [
          {
            from: [
              {
                namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": ARC_RUNNERS_NAMESPACE } },
                podSelector: { matchLabels: { "actions.github.com/scale-set-name": scaleSetName } },
              },
            ],
            ports: [{ protocol: "TCP", port: BUILDKIT_PORT }],
          },
        ],
        // Build steps share this pod's network, so this is all a build can reach.
        egress: [
          {
            to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
            ports: [
              { protocol: "UDP", port: 53 },
              { protocol: "TCP", port: 53 },
            ],
          },
          {
            to: [{ ipBlock: { cidr: "0.0.0.0/0", except: CLUSTER_PRIVATE_RANGES } }],
            ports: [
              { protocol: "TCP", port: 80 },
              { protocol: "TCP", port: 443 },
            ],
          },
        ],
      },
    },
    { provider: install.provider, dependsOn: [install.namespace] },
  );
}

function installCertificates(install: Install, dependsOn: pulumi.Resource[]): k8s.apiextensions.CustomResource {
  const certManager = (
    kind: "Issuer" | "Certificate",
    name: string,
    spec: Record<string, unknown>,
    after: pulumi.Resource[],
  ) =>
    new k8s.apiextensions.CustomResource(
      `${BUILDKITD}-${name}`,
      { apiVersion: "cert-manager.io/v1", kind, metadata: { name, namespace: CI_BUILDKIT_NAMESPACE }, spec },
      { provider: install.provider, dependsOn: [install.namespace, ...after] },
    );
  const ecdsa = { algorithm: "ECDSA", size: 256, rotationPolicy: "Always" };

  const selfSigned = certManager("Issuer", "selfsigned", { selfSigned: {} }, dependsOn);
  const ca = certManager(
    "Certificate",
    "ca",
    {
      isCA: true,
      commonName: "ci-buildkit-ca",
      secretName: "ci-buildkit-ca",
      duration: "87600h",
      privateKey: ecdsa,
      issuerRef: { name: "selfsigned" },
    },
    [selfSigned],
  );
  const issuer = certManager("Issuer", "ca-issuer", { ca: { secretName: "ci-buildkit-ca" } }, [ca]);
  certManager(
    "Certificate",
    "client",
    {
      commonName: "ci-release",
      secretName: CLIENT_TLS_SECRET,
      duration: "17520h",
      usages: ["client auth"],
      privateKey: ecdsa,
      issuerRef: { name: "ca-issuer" },
    },
    [issuer],
  );
  return certManager(
    "Certificate",
    "server",
    {
      dnsNames: ["svc", "svc.cluster.local"].map((zone) => `${BUILDKITD}.${CI_BUILDKIT_NAMESPACE}.${zone}`),
      secretName: SERVER_TLS_SECRET,
      duration: "8760h",
      usages: ["server auth"],
      privateKey: ecdsa,
      issuerRef: { name: "ca-issuer" },
    },
    [issuer],
  );
}

// Never preempts: moving the builder would otherwise evict the runners, and their jobs, in its way.
function installPriorityClass(provider: k8s.Provider): k8s.scheduling.v1.PriorityClass {
  return new k8s.scheduling.v1.PriorityClass(
    "ci-buildkit",
    {
      metadata: { name: "ci-buildkit" },
      value: 0,
      preemptionPolicy: "Never",
      globalDefault: false,
    },
    { provider },
  );
}

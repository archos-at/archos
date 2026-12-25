import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { FILES_BULK_CONVERTING_AT_ONCE, FILES_CONVERTING_AT_ONCE, filesBulkPool, filesDbConnections } from "../config/files";
import { scaledCpuRequest } from "../config/cpu-requests";
import { pullPolicyFor } from "../config/images";
import { BACKFILL_POD, JOB_DEFAULTS, LIGHT_WORKER_RESOURCES, PORT, QDRANT } from "../constants";
import { FILES_RUNTIME_ROLE } from "../data/postgres";
import { commonLabels } from "../platform/namespaces";
import { scrapeAnnotations } from "../platform/scrape";
import { withLangfuseKeysChecksum } from "../platform/langfuse";
import { type RolloutProfile, gracefulShutdown, secretChecksumAnnotations, surgeRollout } from "../platform/rollout";
import { installPdb, onNodeGroup, spreadAcrossNodes } from "../platform/scheduling";
import { hardenedContainerSecurityContext } from "../platform/security";
import { type AppSecrets, type AppWiring, BACKEND_URL, SECRET_NAME, backendQdrantEnv, langfuseApiEnv, sref, srefAs } from "./config";
import { openrouterKeyEnv } from "./model-keys";
import { posthogDeploymentEnv } from "./posthog-env";
import { FILES_ADDRESS, filesUrl } from "./files-address";
import { FILES_ALERT_RULES, filesAlertRules } from "./files-alerts";
import { logicalName, objectName } from "../names";
import { API_TIER, CHAT_TIER } from "./tier-names";

type EnvVar = k8s.types.input.core.v1.EnvVar;
type PodTemplate = k8s.types.input.core.v1.PodTemplateSpec;
type Labels = pulumi.Input<{ [k: string]: string }>;

export type FilesClaims = "all" | "interactive" | "bulk";

const MEMORY_GIB = 2;
const FILE_BYTES_PER_MEMORY = 1 / 4;

export const FILES_CHANGES_PATH = "/api/internal/files/changed";
export const FILES_AGENT_CHANGES_PATH = "/v1/documents/learned";

export const FILES = {
  ...FILES_ADDRESS,
  uid: 65532,
  callers: ["frontend", "bff-jobs", "purger", CHAT_TIER, API_TIER, "agent-worker", "folder-cards-worker", BACKFILL_POD] as const,
  leaseSeconds: 30,
  readDeadlineSeconds: 3600,
  pagesAtOnce: 32,
  modelCallsAtOnce: 64,
  modelCallsPerKey: 32,
  patience: 1,
  resources: {
    requests: { cpu: "500m", memory: `${MEMORY_GIB}Gi` },
    limits: { cpu: "2", memory: `${MEMORY_GIB}Gi` },
  },
  maxBytes: MEMORY_GIB * 1024 ** 3 * FILE_BYTES_PER_MEMORY,
} as const;

export const FILES_MIGRATIONS_DIR = resolve(__dirname, "../../../../apps/files/service/migrations");

export function filesMigrateJobName(dir = FILES_MIGRATIONS_DIR): string {
  const hash = createHash("sha256");
  for (const file of readdirSync(dir).sort()) hash.update(file).update(readFileSync(join(dir, file)));
  return `${logicalName("files-migrate")}-${hash.digest("hex").slice(0, 10)}`;
}

export const FILES_PROBES = { alive: "/livez", ready: "/readyz", metrics: "/metrics" } as const;

export const FILES_ROLLOUT: RolloutProfile = {
  minReadySeconds: 10,
  progressDeadlineSeconds: 600,
  terminationGracePeriodSeconds: FILES.leaseSeconds + 30,
  endpointDrainSeconds: 5,
};

function tellsListeners(claims: FilesClaims): boolean {
  return claims !== "bulk";
}

function convertingAtOnce(claims: FilesClaims): number {
  return claims === "bulk" ? FILES_BULK_CONVERTING_AT_ONCE : FILES_CONVERTING_AT_ONCE;
}

export function filesEnv(w: AppWiring, claims: FilesClaims = "all"): EnvVar[] {
  const { cfg } = w;
  return [
    { name: "FILES_LISTEN", value: `0.0.0.0:${FILES.port}` },
    sref("FILES_DATABASE_URL"),
    { name: "FILES_MIGRATES_AT_START", value: "false" },
    sref("FILES_CALLBACK_TOKEN"),
    sref("FILES_WEB_TOKEN"),
    sref("FILES_AGENT_TOKEN"),
    { name: "FILES_CALLER_KEY", value: cfg.internal.filesCallerKeys.acceptedPublicKeys },
    { name: "FILES_S3_ENDPOINT", value: w.seaweedInternalEndpoint },
    { name: "FILES_S3_BUCKET", value: cfg.seaweedfs.bucket },
    { name: "FILES_TENANT_BUCKET_PREFIX", value: cfg.seaweedfs.tenantBucketPrefix },
    { name: "FILES_S3_ACCESS_KEY", value: cfg.seaweedfs.accessKey },
    srefAs("FILES_S3_SECRET_KEY", "SEAWEED_SECRET_KEY"),
    { name: "FILES_S3_PUBLIC_ENDPOINT", value: w.seaweedPublicEndpoint },
    { name: "FRONTEND_INTERNAL_URL", value: `http://frontend:${PORT.frontend}` },
    { name: "BACKEND_URL", value: BACKEND_URL },
    ...(tellsListeners(claims)
      ? [
          { name: "FILES_CHANGES_URL", value: `http://frontend:${PORT.frontend}${FILES_CHANGES_PATH}` },
          { name: "FILES_AGENT_CHANGES_URL", value: `${BACKEND_URL}${FILES_AGENT_CHANGES_PATH}` },
        ]
      : []),
    ...(w.gotenbergUrl
      ? [
          { name: "GOTENBERG_URL", value: w.gotenbergUrl },
          { name: "FILES_CONVERTING_AT_ONCE", value: String(convertingAtOnce(claims)) },
        ]
      : []),
    { name: "FILES_AT_ONCE", value: String(cfg.files.atOnce) },
    { name: "FILES_CLAIMS", value: claims },
    { name: "FILES_DB_CONNECTIONS", value: String(filesDbConnections(convertingAtOnce(claims))) },
    { name: "FILES_LEASE_SECONDS", value: String(FILES.leaseSeconds) },
    { name: "FILES_READ_DEADLINE_SECONDS", value: String(FILES.readDeadlineSeconds) },
    { name: "FILES_MAX_BYTES", value: String(FILES.maxBytes) },
    { name: "FILES_PAGES_AT_ONCE", value: String(FILES.pagesAtOnce) },
    { name: "FILES_MODEL_CALLS_AT_ONCE", value: String(FILES.modelCallsAtOnce) },
    { name: "FILES_MODEL_CALLS_PER_KEY", value: String(FILES.modelCallsPerKey) },
    { name: "FILES_PATIENCE", value: String(FILES.patience) },
    ...backendQdrantEnv(w),
    { name: "QDRANT_GRPC_URL", value: pulumi.interpolate`http://${QDRANT.name}.${w.namespace}.svc.cluster.local:${PORT.qdrantGrpc}` },
    sref("REDIS_URL"),
    { name: "EMBED_MODEL", value: cfg.llm.embedModel },
    { name: "EMBED_BASE_URL", value: cfg.llm.embedBaseUrl },
    { name: "VLM_MODEL", value: cfg.llm.vlmModel },
    { name: "VLM_BASE_URL", value: cfg.llm.vlmBaseUrl },
    ...openrouterKeyEnv("ingest", SECRET_NAME),
    ...langfuseApiEnv(cfg),
    { name: "BYOK_ALLOW_PRIVATE_BASE_URLS", value: "false" },
    { name: "APP_ENV", value: "production" },
    posthogDeploymentEnv(),
  ];
}

export function filesPodTemplate(
  w: AppWiring,
  secrets: AppSecrets,
  pod: { labels: Labels; claims: FilesClaims; nodeGroup: string | undefined },
): PodTemplate {
  const { port, uid } = FILES;
  const image = w.cfg.files.image;
  return {
    metadata: { labels: pod.labels, annotations: { ...secretChecksumAnnotations(withLangfuseKeysChecksum(w.cfg, secrets.checksum)), ...scrapeAnnotations(port, FILES_PROBES.metrics) } },
    spec: {
      enableServiceLinks: false,
      automountServiceAccountToken: false,
      imagePullSecrets: w.imagePullSecrets,
      terminationGracePeriodSeconds: gracefulShutdown(FILES_ROLLOUT).terminationGracePeriodSeconds,
      securityContext: { runAsNonRoot: true, runAsUser: uid, runAsGroup: uid },
      topologySpreadConstraints: spreadAcrossNodes(pod.labels),
      ...onNodeGroup(pod.nodeGroup),
      containers: [
        {
          name: FILES.name,
          image,
          imagePullPolicy: pullPolicyFor(image),
          securityContext: { ...hardenedContainerSecurityContext(), readOnlyRootFilesystem: true },
          lifecycle: { preStop: { sleep: { seconds: FILES_ROLLOUT.endpointDrainSeconds } } },
          ports: [{ containerPort: port, name: "http" }],
          env: filesEnv(w, pod.claims),
          resources: scaledCpuRequest(FILES.resources),
          startupProbe: { httpGet: { path: FILES_PROBES.alive, port }, periodSeconds: 5, failureThreshold: 60 },
          readinessProbe: { httpGet: { path: FILES_PROBES.ready, port }, periodSeconds: 10 },
          livenessProbe: { httpGet: { path: FILES_PROBES.alive, port }, periodSeconds: 20, failureThreshold: 3 },
        },
      ],
    },
  };
}

export interface Files {
  deployment: k8s.apps.v1.Deployment;
  service: k8s.core.v1.Service;
  pdb: k8s.policy.v1.PodDisruptionBudget;
  alerts: k8s.core.v1.ConfigMap;
  migrate: k8s.batch.v1.Job;
  url: pulumi.Output<string>;
}

export function installFiles(w: AppWiring, cfg: DeployConfig, secrets: AppSecrets, dependsOn: pulumi.Resource[]): Files {
  const { name, port, uid } = FILES;
  const labels = commonLabels(name);
  const image = cfg.files.image;
  const migrate = new k8s.batch.v1.Job(
    filesMigrateJobName(),
    {
      metadata: { namespace: w.namespace, annotations: { "pulumi.com/deletionPropagationPolicy": "background" } },
      spec: {
        backoffLimit: JOB_DEFAULTS.backoffLimit,
        ttlSecondsAfterFinished: JOB_DEFAULTS.ttlSecondsAfterFinished,
        template: {
          metadata: { labels: commonLabels(logicalName("files-migrate")) },
          spec: {
            enableServiceLinks: false,
            automountServiceAccountToken: false,
            imagePullSecrets: w.imagePullSecrets,
            restartPolicy: "OnFailure",
            securityContext: { runAsNonRoot: true, runAsUser: uid, runAsGroup: uid },
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name: "migrate",
                image,
                imagePullPolicy: pullPolicyFor(image),
                securityContext: { ...hardenedContainerSecurityContext(), readOnlyRootFilesystem: true },
                command: ["/usr/local/bin/files", "migrate"],
                env: [
                  srefAs("FILES_DATABASE_URL", "FILES_MIGRATION_DATABASE_URL"),
                  { name: "FILES_RUNTIME_ROLE", value: FILES_RUNTIME_ROLE },
                ],
                resources: scaledCpuRequest(LIGHT_WORKER_RESOURCES),
              },
            ],
          },
        },
      },
    },
    { provider: w.provider, dependsOn: [secrets.secret, ...dependsOn], ignoreChanges: ["spec"] },
  );

  const deployment = new k8s.apps.v1.Deployment(
    name,
    {
      metadata: { name, namespace: w.namespace, labels },
      spec: {
        replicas: cfg.files.replicas,
        selector: { matchLabels: labels },
        ...surgeRollout(FILES_ROLLOUT),
        template: filesPodTemplate(w, secrets, {
          labels,
          claims: filesBulkPool(cfg.files) ? "interactive" : "all",
          nodeGroup: cfg.nodeGroups.app,
        }),
      },
    },
    { provider: w.provider, dependsOn: [secrets.secret, migrate, ...dependsOn] },
  );

  const service = new k8s.core.v1.Service(
    name,
    {
      metadata: { name, namespace: w.namespace, labels },
      spec: { selector: labels, ports: [{ port, targetPort: port, name: "http" }] },
    },
    { provider: w.provider, dependsOn: deployment },
  );

  const pdb = installPdb(name, w.namespace, w.provider, labels, [deployment]);
  const alerts = new k8s.core.v1.ConfigMap(
    FILES_ALERT_RULES,
    {
      metadata: { name: FILES_ALERT_RULES, namespace: w.namespace, labels: commonLabels("files-alerts") },
      data: { "files.rules.yaml": filesAlertRules(objectName("namespace")) },
    },
    { provider: w.provider },
  );
  return { deployment, service, pdb, alerts, migrate, url: pulumi.output(filesUrl()) };
}

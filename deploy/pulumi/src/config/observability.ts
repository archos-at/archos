import * as pulumi from "@pulumi/pulumi";
import { BACKFILL_POD, LANGFUSE, QDRANT, RABBITMQ_CLUSTER, SEAWEED, VOLUME_COPY_POD, volumeMoveJob } from "../constants";
import { objectName } from "../names";
import { BACKGROUND_WORK } from "./background-work";
import { CMS } from "./cms";

export interface ObservabilityConfig {
  enabled: boolean;
  collectorImage: string;
  oidcIssuer: string;
  oidcClientId: string;
  oidcClientSecret: pulumi.Output<string>;
}

export interface PlatformOidc {
  otelOidcIssuer: string;
  otelOidcClientId: string;
  otelOidcClientSecret: pulumi.Output<string> | undefined;
}

export interface CollectorConsumers {
  langfuseEnabled: boolean;
  posthogLogsEnabled: boolean;
  posthogMetricsEnabled: boolean;
  posthogTracesEnabled: boolean;
}

export function loadObservability(
  cfg: pulumi.Config,
  observabilityFlag: boolean,
  { otelOidcIssuer, otelOidcClientId, otelOidcClientSecret }: PlatformOidc,
  { langfuseEnabled, posthogLogsEnabled, posthogMetricsEnabled, posthogTracesEnabled }: CollectorConsumers,
): ObservabilityConfig {
  const collectorEnabled = observabilityFlag && (langfuseEnabled || posthogLogsEnabled || posthogMetricsEnabled || posthogTracesEnabled);
  if (observabilityFlag && !collectorEnabled) {
    pulumi.log.warn(
      "OTel Collector (ADR-0029) not deployed: nothing consumes it. Enable Langfuse " +
        "(it also needs the otelOidc* application) or one of the stack keys " +
        "posthogLogsEnabled, posthogMetricsEnabled and posthogTracesEnabled, or set " +
        "grid-oib:observabilityEnabled=false to silence this.",
    );
  }
      return {
    enabled: collectorEnabled,
    collectorImage:
      cfg.get("collectorImage") ??
      // Digest of the 0.167.0 tag as of 2026-12-19; bumped from 0.166.0 for Go 1.27.5 (CVE-2026-97044 and five more).
      "otel/opentelemetry-collector-contrib@sha256:f563e1c93442c64c14b6922c9ec92ef611b74af509987e17014e685d64f2b8d0",
    oidcIssuer: otelOidcIssuer,
    oidcClientId: otelOidcClientId,
    oidcClientSecret: otelOidcClientSecret ?? pulumi.output(""),
  };
}

export const LOG_SHIPPER = {
  name: "otel-logs",
  namespace: "observability",
  podLogDir: "/var/log/pods",
  maxLineBytes: 16 * 1024,
  infoSamplePercent: 10,
  unsampledPodPrefixes: [
    BACKFILL_POD,
    QDRANT.snapshotJob,
    ...[
      QDRANT.name,
      SEAWEED.filer,
      LANGFUSE.clickhouse,
      objectName("pgCluster"),
      BACKGROUND_WORK.cluster,
      CMS.cluster,
      RABBITMQ_CLUSTER,
    ].map(volumeMoveJob),
    VOLUME_COPY_POD,
  ],
  otlpInstrumentedContainers: [
    "agent-worker",
    "api",
    "bff-jobs",
    "chat",
    "folder-cards-worker",
    "frontend",
    "purger",
  ],
  ownContainers: ["collector"],
  noisyContainers: [
    "clickhouse",
    "dragonfly",
    "filer",
    "langfuse-web",
    "langfuse-worker",
    "master",
    "pgbouncer",
    "postgres",
    "qdrant",
    "rabbitmq",
    "volume",
  ],
} as const;

export const LOG_SOURCE_ATTRIBUTE = "collector.log.source";
export const LOG_SOURCE = { container: "container", event: "k8s.event" } as const;

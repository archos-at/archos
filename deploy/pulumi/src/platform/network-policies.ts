import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from '../config'
import { backendAutoscaled } from '../config/chat-tier'
import { CLAMAV } from "../clamav-constants";
import { BACKFILL_POD, EDGE_RATE_LIMIT, GOTENBERG, LANGFUSE, PORT, QDRANT } from "../constants";
import { KEDA_NAMESPACE, KEDA_OPERATOR_LABEL } from "./keda";
import { MCP_GATEWAY, MCP_GATEWAY_PORT, MCP_GATEWAY_STATS_PORT } from "./mcp-gateway-config";
import { API_TIER, CHAT_TIER } from "../app/tier-names";
import { PUBLIC_SOURCE_FETCHER } from "../app/public-source-fetcher";
import { BROWSER_RENDERER } from "../app/browser-renderer";
import { FILES } from "../app/files";
import { FILES_BULK } from "../app/files-bulk";
import { filesEgress } from "../app/files-egress";
import { filesBulkPool } from "../config/files";
import { CNPG_INSTANCE_LABEL, CNPG_POOLER_LABEL } from "../data/cnpg";
import { CLUSTER_NAME } from "../data/postgres";
import { CODE_RUNNER } from "../app/code-runner";
import { LOG_SHIPPER } from "../config/observability";
import { HEALTH_PORT, OTLP_GRPC_PORT, OTLP_HTTP_PORT, SHIPPER_OTLP_PORT } from "./collector-config";
import { METRICS_EXPORT_PORT } from "./otel-collector";

const LANGFUSE_WEB = LANGFUSE.web;
const LANGFUSE_WORKER = LANGFUSE.worker;
const CLICKHOUSE = LANGFUSE.clickhouse;

const OTEL_COLLECTOR = "otel-collector";
const OTEL_AGENT_POD = { podSelector: { matchLabels: { "app.kubernetes.io/name": "otel-agent" } } };

export const LANGFUSE_BACKEND_CALLERS = [CHAT_TIER, API_TIER, "agent-worker"] as const;

export const FILES_PODS = [FILES.name, FILES_BULK.name] as const;

export const QDRANT_CALLERS = [
  CHAT_TIER,
  API_TIER,
  "agent-worker",
  "folder-cards-worker",
  ...FILES_PODS,
  QDRANT.snapshotJob,
  QDRANT.opsLabel,
  BACKFILL_POD,
] as const;

export function installNetworkPolicies(
  cfg: DeployConfig,
  provider: k8s.Provider,
  namespace: pulumi.Input<string>,
): k8s.networking.v1.NetworkPolicy[] {
  const policies: k8s.networking.v1.NetworkPolicy[] = [];
  const nsLabel = (name: string) => ({
    namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": name } },
  });
  const mk = (
    name: string,
    spec: k8s.types.input.networking.v1.NetworkPolicySpec,
  ) => {
    policies.push(new k8s.networking.v1.NetworkPolicy(name, { metadata: { name, namespace }, spec }, { provider }));
  };

  mk("default-deny-ingress", {
    podSelector: {},
    policyTypes: ["Ingress"],
  });

  const langfuseWithheld = cfg.langfuse.enabled
    ? [LANGFUSE_WEB, LANGFUSE_WORKER, CLICKHOUSE]
    : [];
  mk("allow-same-namespace", {
    podSelector: {
      matchExpressions: [
        {
          key: "app.kubernetes.io/name",
          operator: "NotIn",
          values: [
            ...langfuseWithheld,
            ...(cfg.gotenberg.enabled ? [GOTENBERG.name] : []),
            ...(cfg.codeRunner.enabled ? [CODE_RUNNER.name] : []),
            ...(cfg.browserRenderer.enabled ? [BROWSER_RENDERER.name] : []),
            ...FILES_PODS,
            ...(cfg.malwareScan.enabled ? [CLAMAV.name] : []),
            PUBLIC_SOURCE_FETCHER.name,
            QDRANT.name,
            ...(cfg.mcpGateway.enabled ? [MCP_GATEWAY.name] : []),
            ...(cfg.posthog.logsEnabled ? [OTEL_COLLECTOR] : []),
          ],
        },
      ],
    },
    policyTypes: ["Ingress"],
    ingress: [{ from: [{ podSelector: {} }] }],
  });

  const cnpgManaged = (label: string) => ({ matchExpressions: [{ key: label, operator: "Exists" }] });
  mk("allow-cnpg-operator", {
    podSelector: cnpgManaged(CNPG_INSTANCE_LABEL),
    policyTypes: ["Ingress"],
    ingress: [{ from: [nsLabel("cnpg-system")] }],
  });
  mk("allow-cnpg-operator-to-pooler", {
    podSelector: cnpgManaged(CNPG_POOLER_LABEL),
    policyTypes: ["Ingress"],
    ingress: [{ from: [nsLabel("cnpg-system")] }],
  });

  mk("allow-edge-to-frontend", {
    podSelector: { matchLabels: { "app.kubernetes.io/name": "frontend" } },
    policyTypes: ["Ingress"],
    ingress: [
      { from: [nsLabel("envoy-gateway-system")], ports: [{ protocol: "TCP", port: PORT.frontend }] },
    ],
  });

  mk("allow-edge-to-seaweedfs", {
    podSelector: { matchLabels: { "app.kubernetes.io/name": "seaweedfs" } },
    policyTypes: ["Ingress"],
    ingress: [
      { from: [nsLabel("envoy-gateway-system")], ports: [{ protocol: "TCP", port: PORT.seaweedS3 }] },
    ],
  });

  mk("allow-edge-to-web", {
    podSelector: { matchLabels: { "app.kubernetes.io/name": "web" } },
    policyTypes: ["Ingress"],
    ingress: [
      { from: [nsLabel("envoy-gateway-system")], ports: [{ protocol: "TCP", port: PORT.web }] },
    ],
  });

  if (cfg.rateLimit.enabled) {
    mk("allow-edge-to-ratelimit-store", {
      podSelector: {
        matchLabels: { "app.kubernetes.io/name": EDGE_RATE_LIMIT.storeService },
      },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [nsLabel("envoy-gateway-system")],
          ports: [{ protocol: "TCP", port: PORT.redis }],
        },
      ],
    });
  }

  mk("allow-edge-to-acme-solver", {
    podSelector: { matchLabels: { "acme.cert-manager.io/http01-solver": "true" } },
    policyTypes: ["Ingress"],
    ingress: [{ from: [nsLabel("envoy-gateway-system")] }],
  });

  if (cfg.langfuse.enabled) {
    mk("allow-edge-to-langfuse", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": LANGFUSE_WEB } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [nsLabel("envoy-gateway-system")],
          ports: [{ protocol: "TCP", port: PORT.langfuseWeb }],
        },
      ],
    });
  }

  const langfuseCallers = (name: string, pods: readonly string[]) =>
    mk(name, {
      podSelector: { matchLabels: { "app.kubernetes.io/name": LANGFUSE_WEB } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: pods.map((pod) => ({ podSelector: { matchLabels: { "app.kubernetes.io/name": pod } } })),
          ports: [{ protocol: "TCP", port: PORT.langfuseWeb }],
        },
      ],
    });
  if (cfg.langfuse.enabled) {
    langfuseCallers("allow-collector-to-langfuse", [OTEL_COLLECTOR]);
    langfuseCallers("allow-workers-to-langfuse", ["purger", "bff-jobs", ...FILES_PODS]);
    langfuseCallers("allow-frontend-to-langfuse", ["frontend"]);
    langfuseCallers("allow-backend-to-langfuse", LANGFUSE_BACKEND_CALLERS);
  }

  if (cfg.langfuse.enabled) {
    mk("allow-langfuse-to-clickhouse", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": CLICKHOUSE } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [
            { podSelector: { matchLabels: { "app.kubernetes.io/name": LANGFUSE_WEB } } },
            { podSelector: { matchLabels: { "app.kubernetes.io/name": LANGFUSE_WORKER } } },
          ],
          ports: [
            { protocol: "TCP", port: PORT.clickhouseHttp },
            { protocol: "TCP", port: PORT.clickhouseNative },
          ],
        },
      ],
    });
  }

  if (cfg.gotenberg.enabled) {
    mk("gotenberg-files-only", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": GOTENBERG.name } },
      policyTypes: ["Ingress", "Egress"],
      ingress: [
        {
          from: [
            ...FILES_PODS.map((name) => ({ podSelector: { matchLabels: { "app.kubernetes.io/name": name } } })),
            ...(cfg.posthog.metricsEnabled ? [OTEL_AGENT_POD] : []),
          ],
          ports: [{ protocol: "TCP", port: PORT.gotenberg }],
        },
      ],
      egress: [],
    });
  }

  if (cfg.codeRunner.enabled) {
    mk("code-runner-agent-only", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": CODE_RUNNER.name } },
      policyTypes: ["Ingress", "Egress"],
      ingress: [
        {
          from: CODE_RUNNER.callers.map((name) => ({
            podSelector: { matchLabels: { "app.kubernetes.io/name": name } },
          })),
          ports: [{ protocol: "TCP", port: CODE_RUNNER.port }],
        },
      ],
      egress: cfg.browserRenderer.enabled
        ? [
            {
              to: [{ podSelector: { matchLabels: { "app.kubernetes.io/name": BROWSER_RENDERER.name } } }],
              ports: [{ protocol: "TCP", port: BROWSER_RENDERER.port }],
            },
          ]
        : [],
    });
  }

  if (cfg.browserRenderer.enabled) {
    mk("browser-renderer-code-runner-only", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": BROWSER_RENDERER.name } },
      policyTypes: ["Ingress", "Egress"],
      ingress: [
        {
          from: BROWSER_RENDERER.callers.map((name) => ({
            podSelector: { matchLabels: { "app.kubernetes.io/name": name } },
          })),
          ports: [{ protocol: "TCP", port: BROWSER_RENDERER.port }],
        },
      ],
      egress: [],
    });
  }

  mk("files-callers-only", {
    podSelector: { matchLabels: { "app.kubernetes.io/name": FILES.name } },
    policyTypes: ["Ingress"],
    ingress: [
      {
        from: [
          ...FILES.callers.map((name) => ({
            podSelector: { matchLabels: { "app.kubernetes.io/name": name } },
          })),
          ...(cfg.posthog.metricsEnabled ? [OTEL_AGENT_POD] : []),
        ],
        ports: [{ protocol: "TCP", port: FILES.port }],
      },
    ],
  });

  if (cfg.posthog.metricsEnabled) {
    mk("files-bulk-scrape-only", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": FILES_BULK.name } },
      policyTypes: ["Ingress"],
      ingress: [{ from: [OTEL_AGENT_POD], ports: [{ protocol: "TCP", port: FILES.port }] }],
    });
  }

  mk("files-egress", {
    podSelector: { matchExpressions: [{ key: "app.kubernetes.io/name", operator: "In", values: [...FILES_PODS] }] },
    policyTypes: ["Egress"],
    egress: filesEgress(cfg).map(({ to, ports }) => ({
      to: [...to],
      ports: ports.flatMap(({ port, protocols }) => protocols.map((protocol) => ({ protocol, port }))),
    })),
  });

  const kedaOperator = [{ ...nsLabel(KEDA_NAMESPACE), podSelector: { matchLabels: { ...KEDA_OPERATOR_LABEL } } }];

  if (backendAutoscaled(cfg)) {
    mk(`allow-keda-to-${CHAT_TIER}`, {
      podSelector: { matchLabels: { "app.kubernetes.io/name": CHAT_TIER } },
      policyTypes: ["Ingress"],
      ingress: [{ from: kedaOperator, ports: [{ protocol: "TCP", port: PORT.backend }] }],
    });
  }

  if (filesBulkPool(cfg.files)) {
    mk("allow-keda-to-postgres", {
      podSelector: { matchLabels: { [CNPG_INSTANCE_LABEL]: CLUSTER_NAME } },
      policyTypes: ["Ingress"],
      ingress: [{ from: kedaOperator, ports: [{ protocol: "TCP", port: PORT.postgres }] }],
    });
  }

  const qdrantPod = { podSelector: { matchLabels: { "app.kubernetes.io/name": QDRANT.name } } };
  mk("allow-app-to-qdrant", {
    ...qdrantPod,
    policyTypes: ["Ingress"],
    ingress: [
      {
        from: QDRANT_CALLERS.map((name) => ({
          podSelector: { matchLabels: { "app.kubernetes.io/name": name } },
        })),
        ports: [
          { protocol: "TCP", port: PORT.qdrantHttp },
          { protocol: "TCP", port: PORT.qdrantGrpc },
        ],
      },
    ],
  });
  mk("qdrant-peers", {
    ...qdrantPod,
    policyTypes: ["Ingress"],
    ingress: [
      {
        from: [qdrantPod],
        ports: [
          { protocol: "TCP", port: PORT.qdrantHttp },
          { protocol: "TCP", port: PORT.qdrantGrpc },
          { protocol: "TCP", port: PORT.qdrantP2p },
        ],
      },
    ],
  });

  if (cfg.observability.enabled) {
    mk("allow-collector-to-qdrant-metrics", {
      ...qdrantPod,
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [{ podSelector: { matchLabels: { "app.kubernetes.io/name": "otel-collector" } } }],
          ports: [{ protocol: "TCP", port: PORT.qdrantMetrics }],
        },
      ],
    });
  }

  if (cfg.qdrant.dashboard.enabled) {
    mk("allow-edge-to-qdrant-dashboard", {
      ...qdrantPod,
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [nsLabel("envoy-gateway-system")],
          ports: [{ protocol: "TCP", port: PORT.qdrantHttp }],
        },
      ],
    });
  }

  if (cfg.posthog.logsEnabled) {
    mk("allow-log-shipper-to-collector", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": "otel-collector" } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [{ ...nsLabel(LOG_SHIPPER.namespace), podSelector: { matchLabels: { "app.kubernetes.io/name": LOG_SHIPPER.name } } }],
          ports: [{ protocol: "TCP", port: SHIPPER_OTLP_PORT }],
        },
      ],
    });
  }

  if (cfg.posthog.logsEnabled) {
    mk("allow-same-namespace-to-collector", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": OTEL_COLLECTOR } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [{ podSelector: {} }],
          ports: [OTLP_GRPC_PORT, OTLP_HTTP_PORT, HEALTH_PORT, METRICS_EXPORT_PORT].map((port) => ({ protocol: "TCP", port })),
        },
      ],
    });
  }

  if (cfg.langfuse.enabled && cfg.posthog.metricsEnabled) {
    mk("allow-agent-to-clickhouse-metrics", {
        podSelector: { matchLabels: { "app.kubernetes.io/name": CLICKHOUSE } },
        policyTypes: ["Ingress"],
        ingress: [{ from: [OTEL_AGENT_POD], ports: [{ protocol: "TCP", port: PORT.clickhouseMetrics }] }],
      });
  }

  const mcpGatewayPod = { podSelector: { matchLabels: { "app.kubernetes.io/name": MCP_GATEWAY.name } } };
  if (cfg.mcpGateway.enabled && cfg.posthog.metricsEnabled) {
    mk("allow-agent-to-platform-mcp-gateway-metrics", {
      ...mcpGatewayPod,
      policyTypes: ["Ingress"],
      ingress: [{ from: [OTEL_AGENT_POD], ports: [{ protocol: "TCP", port: MCP_GATEWAY_STATS_PORT }] }],
    });
  }
  if (cfg.mcpGateway.enabled) {
    mk("allow-edge-to-platform-mcp-gateway", {
      ...mcpGatewayPod,
      policyTypes: ["Ingress"],
      ingress: [{ from: [nsLabel("envoy-gateway-system")], ports: [{ protocol: "TCP", port: MCP_GATEWAY_PORT }] }],
    });
  }

  if (cfg.mcpGateway.enabled && cfg.langfuse.enabled) {
    mk("allow-platform-mcp-gateway-to-langfuse", {
        podSelector: { matchLabels: { "app.kubernetes.io/name": LANGFUSE_WEB } },
        policyTypes: ["Ingress"],
        ingress: [{ from: [mcpGatewayPod], ports: [{ protocol: "TCP", port: PORT.langfuseWeb }] }],
      });
  }

  if (cfg.malwareScan.enabled) {
    mk("clamav-bff-only", {
      podSelector: { matchLabels: { "app.kubernetes.io/name": CLAMAV.name } },
      policyTypes: ["Ingress"],
      ingress: [
        {
          from: [
            { podSelector: { matchLabels: { "app.kubernetes.io/name": "frontend" } } },
            { podSelector: { matchLabels: { "app.kubernetes.io/name": "bff-jobs" } } },
          ],
          ports: [{ protocol: "TCP", port: CLAMAV.port }],
        },
      ],
    });
  }


  return policies;
}

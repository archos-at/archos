import * as k8s from "@pulumi/kubernetes";
import { PLATFORM_RESOURCES, HELM_RELEASE_TIMEOUT_SECONDS } from "../constants";
import { scrapeAnnotations } from "./scrape";
import { scaledCpuRequest } from "../config/cpu-requests";
import type { DeployConfig } from "../config";
import { offReleaseMachine } from "./scheduling";

export const KEDA_NAMESPACE = "keda";

export const KEDA_CHART_VERSION = "2.21.0";

export const KEDA_OPERATOR_LABEL = { "app.kubernetes.io/name": "keda-operator" } as const;
const KEDA_OPERATOR_METRICS_PORT = 8080;

export function installKeda(cfg: DeployConfig, provider: k8s.Provider): k8s.helm.v3.Release {
  const ns = new k8s.core.v1.Namespace("keda-ns", { metadata: { name: KEDA_NAMESPACE } }, { provider });
  return new k8s.helm.v3.Release(
    "keda",
    {
      chart: "keda",
      version: KEDA_CHART_VERSION,
      timeout: HELM_RELEASE_TIMEOUT_SECONDS,
      namespace: ns.metadata.name,
      repositoryOpts: { repo: "https://kedacore.github.io/charts" },
      values: {
        resources: {
          operator: scaledCpuRequest(PLATFORM_RESOURCES.kedaOperator),
          metricServer: scaledCpuRequest(PLATFORM_RESOURCES.kedaMetricServer),
          webhooks: scaledCpuRequest(PLATFORM_RESOURCES.kedaWebhooks),
        },
        prometheus: { operator: { enabled: true, port: KEDA_OPERATOR_METRICS_PORT } },
        podAnnotations: { keda: scrapeAnnotations(KEDA_OPERATOR_METRICS_PORT) },
        ...offReleaseMachine(cfg),
      },
    },
    { provider, dependsOn: [ns] },
  );
}

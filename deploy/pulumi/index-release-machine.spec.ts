import { describe, it, expect, vi } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { type Rendered, captureResources, renderProgram } from "./src/test-support/render-stack";
import { baseStackConfig, ciReleaseRunnersStackConfig, otherNodeGroupsStackConfig } from "./src/test-support/stack-config";

const RESOURCES = captureResources();
const OFF = { ...baseStackConfig(), ...otherNodeGroupsStackConfig() };
const ON = { ...OFF, ...ciReleaseRunnersStackConfig() };

async function render(config: Record<string, string>): Promise<Rendered[]> {
  RESOURCES.length = 0;
  pulumi.runtime.setAllConfig(config);
  vi.resetModules();
  await renderProgram(() => import("./index"));
  return [...RESOURCES];
}

const chartsAndIssuers = (resources: Rendered[]) =>
  Object.fromEntries(
    resources
      .filter((r) => /:Release$|:ClusterIssuer$/.test(r.type))
      .map((r) => [r.name, r.inputs.values ?? r.inputs.spec]),
  );

describe("the release machine", () => {
  it("gets no chart's or solver's pod: each names the app nodes", async () => {
    const on = chartsAndIssuers(await render(ON));
    const app = { nodeSelector: { "k8s.at/node-group": otherNodeGroupsStackConfig()["grid-oib:nodeGroupApp"] } };
    expect(on["cert-manager"]).toMatchObject({ ...app, webhook: app, cainjector: app, startupapicheck: app });
    expect(on["letsencrypt-issuer"].acme.solvers[0].http01.gatewayHTTPRoute.podTemplate.spec).toEqual(app);
    expect(on["envoy-gateway"]).toMatchObject({ deployment: { pod: app }, certgen: { job: app } });
    expect(on.keda).toMatchObject(app);
    expect(on["cloudnative-pg"]).toMatchObject(app);
  }, 120_000);

  it("keeps the edge's proxies and rate limit service off it, and touches neither before", async () => {
    const edge = (resources: Rendered[]) => {
      const proxy = resources.find((r) => /:EnvoyProxy$/.test(r.type))!.inputs.spec.provider.kubernetes;
      const gateway = resources.find((r) => r.name === "envoy-gateway" && /:Release$/.test(r.type))!.inputs.values;
      const rateLimit = gateway.config.envoyGateway.provider?.kubernetes.rateLimitDeployment;
      return [proxy.envoyDeployment.pod.nodeSelector, rateLimit?.pod?.nodeSelector];
    };
    const limited = { "grid-oib:rateLimitEnabled": "true" };
    const app = { "k8s.at/node-group": otherNodeGroupsStackConfig()["grid-oib:nodeGroupApp"] };
    expect(edge(await render({ ...ON, ...limited }))).toEqual([app, app]);
    expect(edge(await render({ ...OFF, ...limited }))).toEqual([undefined, undefined]);
  }, 120_000);

  it("changes no chart while there is none", async () => {
    const off = chartsAndIssuers(await render(OFF));
    for (const name of ["cert-manager", "letsencrypt-issuer", "envoy-gateway", "keda", "cloudnative-pg"]) {
      expect(off[name], name).toBeDefined();
      expect(JSON.stringify(off[name]), name).not.toMatch(/nodeSelector|podTemplate/);
    }
  }, 120_000);

  it("patches the RabbitMQ operator, whose manifest is upstream's, only while there is one", async () => {
    const patches = (resources: Rendered[]) => resources.filter((r) => r.type === "kubernetes:apps/v1:DeploymentPatch");
    expect(patches(await render(OFF))).toEqual([]);
    const [patch, ...others] = patches(await render(ON));
    expect(others).toEqual([]);
    expect(patch.inputs.metadata).toMatchObject({ name: "rabbitmq-cluster-operator", namespace: "rabbitmq-system" });
    expect(patch.inputs.spec.template.spec.nodeSelector).toEqual({
      "k8s.at/node-group": otherNodeGroupsStackConfig()["grid-oib:nodeGroupApp"],
    });
  }, 120_000);
});

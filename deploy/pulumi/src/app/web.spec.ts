import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "../test-support/stack-config";

type Probe = { httpGet?: { path?: string; port?: number } };
type Container = {
  name: string;
  command?: string[];
  env?: Array<{ name: string; value?: string }>;
  readinessProbe?: Probe;
  livenessProbe?: Probe;
};
let container: Container | undefined;

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      if (args.type === "kubernetes:apps/v1:Deployment" && args.name === "web") {
        container = args.inputs.spec.template.spec.containers[0];
      }
      return { id: `${args.name}-id`, state: args.inputs };
    },
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

const webDir = join(__dirname, "..", "..", "..", "..", "apps", "website");

describe("the web Deployment", () => {
  beforeAll(async () => {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), "grid-oib:observabilityEnabled": "false" });
    const { loadConfig } = await import("../config");
    const { installWeb } = await import("./web");
    const provider = new k8s.Provider("test", { kubeconfig: "apiVersion: v1" });
    const web = installWeb(loadConfig(), provider, "grid", [], []);
    await new Promise((resolve) => web.deployment.id.apply(resolve));
  });

  it("probes the health route the website's server answers, not a page", async () => {
    const { WEB_HEALTH_PATH } = await import("./web");
    const headers = await import(pathToFileURL(join(webDir, "runtime", "security-headers.mjs")).href);
    expect(headers.HEALTH_PATH).toBe(WEB_HEALTH_PATH);
    expect(container?.readinessProbe?.httpGet?.path).toBe(WEB_HEALTH_PATH);
    expect(container?.livenessProbe?.httpGet?.path).toBe(WEB_HEALTH_PATH);
  });

  it("has the server entry file the website's image starts", () => {
    expect(existsSync(join(webDir, "runtime", "server.mjs"))).toBe(true);
  });
});

describe("the web Deployment's PostHog env", () => {
  async function webEnv(values: Record<string, string>) {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), "grid-oib:observabilityEnabled": "false", ...values });
    const { loadConfig } = await import("../config");
    const { installWeb } = await import("./web");
    const provider = new k8s.Provider("test", { kubeconfig: "apiVersion: v1" });
    const web = installWeb(loadConfig(), provider, "grid", [], []);
    await new Promise((resolve) => web.deployment.id.apply(resolve));
    return (container?.env ?? []).filter((e) => e.name.startsWith("PUBLIC_POSTHOG_"));
  }

  it.each([
    ["host", { "grid-oib:posthogHost": "" }],
    ["token", { "grid-oib:posthogProjectToken": "" }],
    ["both", { "grid-oib:posthogHost": "", "grid-oib:posthogProjectToken": "" }],
  ])("carries nothing once the %s is emptied, never a half-configured pod", async (_what, values) => {
    expect(await webEnv(values)).toEqual([]);
  });
});

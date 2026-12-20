import { describe, it, expect } from "vitest";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "./test-support/stack-config";
import { PROVIDER_LIMIT_DEFAULTS } from "./config/provider-limits.generated";

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => ({
      id: `${args.name}-id`,
      state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } },
    }),
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

async function load(config: Record<string, string> = {}) {
  pulumi.runtime.setAllConfig({
    ...baseStackConfig(),
    "grid-oib:allowPlaintextJobPayloads": "true",
    "grid-oib:observabilityEnabled": "false",
    ...config,
  });
  const configModule = await import("./config");
  return { cfg: configModule.loadConfig() };
}

describe("the budget reaches the pods that spend it", () => {
  it("is emitted from the stack's numbers, under the names the Python modules read", async () => {
    const { cfg } = await load({
      "grid-oib:providerLimitCeiling": "100",
      "grid-oib:providerModelLimitCeiling": "20",
    });
    const { backendEnv, folderCardsWorkerEnv } = await import("./app/config");
    const wiring = {
      cfg,
      namespace: "grid",
      provider: new k8s.Provider("test-env", { kubeconfig: "apiVersion: v1" }),
      redisUrl: pulumi.output("redis://dragonfly:6379"),
      seaweedInternalEndpoint: pulumi.output("http://seaweedfs:8333"),
      seaweedPublicEndpoint: pulumi.output("https://s3.example.test"),
      dsn: () => pulumi.output("postgresql://x"),
      imagePullSecrets: [],
    };
    const expected = {
      PROVIDER_LIMIT_CEILING: "100",
      PROVIDER_MODEL_LIMIT_CEILING: "20",
    };

    for (const env of [backendEnv(wiring as never), folderCardsWorkerEnv(wiring as never, "/tmp/alive")]) {
      const literal = Object.fromEntries(env.map((e) => [e.name, e.value]));
      expect(literal).toMatchObject(expected);
    }

    expect(Object.keys(expected).sort()).toEqual(Object.keys(PROVIDER_LIMIT_DEFAULTS).sort());
  });

  it("states the numbers the Python modules default to, so the stack file is where they are read", async () => {
    const { cfg } = await load();

    expect({
      PROVIDER_LIMIT_CEILING: cfg.providerLimits.limitCeiling,
      PROVIDER_MODEL_LIMIT_CEILING: cfg.providerLimits.modelLimitCeiling,
    }).toEqual(PROVIDER_LIMIT_DEFAULTS);
  });
});

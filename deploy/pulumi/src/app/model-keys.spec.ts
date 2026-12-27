import { describe, it, expect } from "vitest";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "../test-support/stack-config";
import { OPENROUTER_KEY_ENV, OPENROUTER_SECRET_KEY } from "./model-keys";
import { LEGACY_PROJECT } from "../names";

const key = (name: string): string => `${LEGACY_PROJECT}:${name}`;

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => ({ id: `${args.name}-id`, state: args.inputs }),
    call: () => ({}),
  },
  LEGACY_PROJECT,
  "test",
  false,
);

type EnvVar = k8s.types.input.core.v1.EnvVar;

function resolve<T>(value: pulumi.Input<T>): Promise<T> {
  return new Promise((done) => pulumi.output(value).apply((v) => done(v as T)));
}

const OWN_KEYS = {
  [key("openrouterChatKey")]: "or-chat", // pragma: allowlist secret
  [key("openrouterResearchKey")]: "or-research", // pragma: allowlist secret
  [key("openrouterIngestKey")]: "or-ingest", // pragma: allowlist secret
};

async function load(config: Record<string, string>) {
  pulumi.runtime.setAllConfig({ ...baseStackConfig(), [key("observabilityEnabled")]: "false", ...config });
  const { loadConfig } = await import("../config");
  const app = await import("./config");
  const { bffJobsEnv } = await import("./bff-jobs-env");
  const cfg = loadConfig();
  const wiring = {
    cfg,
    namespace: "app",
    provider: new k8s.Provider("test-keys", { kubeconfig: "apiVersion: v1" }),
    redisUrl: pulumi.output("redis://dragonfly:6379"),
    seaweedInternalEndpoint: pulumi.output("http://seaweedfs:8333"),
    seaweedPublicEndpoint: pulumi.output("https://s3.example.test"),
    qdrantUrl: pulumi.output("http://qdrant:6333"),
    dsn: () => pulumi.output("postgresql://x"),
    imagePullSecrets: [],
  };
  const tiers: Record<string, EnvVar[]> = {
    chat: app.chatEnv(wiring as never),
    api: app.apiEnv(wiring as never),
    "agent-worker": app.workerEnv(wiring as never),
    "folder-cards-worker": app.folderCardsWorkerEnv(wiring as never, "/tmp/alive"),
    frontend: app.frontendEnv(wiring as never),
    "bff-jobs": bffJobsEnv(wiring as never),
  };
  const secret = app.buildSecrets(wiring as never);
  const stringData = await resolve(secret.secret.stringData as pulumi.Input<Record<string, string>>);
  return { tiers, stringData };
}

function keyRefs(env: EnvVar[]): Record<string, string> {
  return Object.fromEntries(
    env
      .filter((e) => (OPENROUTER_KEY_ENV as readonly string[]).includes(e.name as string))
      .map((e) => [e.name, (e.valueFrom as { secretKeyRef: { key: string } }).secretKeyRef.key]),
  );
}

const EXPECTED_WORKLOAD: Record<string, keyof typeof OPENROUTER_SECRET_KEY> = {
  chat: "chat",
  api: "chat",
  "agent-worker": "research",
  "folder-cards-worker": "ingest",
  frontend: "chat",
  "bff-jobs": "chat",
};

describe("one OpenRouter key per workload", () => {
  it("gives each tier only its own workload's key, under every name the code reads", async () => {
    const { tiers } = await load(OWN_KEYS);
    for (const [tier, env] of Object.entries(tiers)) {
      const refs = keyRefs(env);
      const own = OPENROUTER_SECRET_KEY[EXPECTED_WORKLOAD[tier]];
      expect(Object.keys(refs).length, tier).toBeGreaterThan(0);
      expect(new Set(Object.values(refs)), tier).toEqual(new Set([own]));
      const backendTier = tier !== "frontend" && tier !== "bff-jobs";
      expect(Object.keys(refs).sort(), tier).toEqual(
        backendTier ? [...OPENROUTER_KEY_ENV].sort() : ["OPENROUTER_API_KEY"],
      );
    }
  });

  it("puts each stack secret in the Secret under its workload's key", async () => {
    const { stringData } = await load(OWN_KEYS);
    expect(stringData[OPENROUTER_SECRET_KEY.chat]).toBe("or-chat");
    expect(stringData[OPENROUTER_SECRET_KEY.research]).toBe("or-research");
    expect(stringData[OPENROUTER_SECRET_KEY.ingest]).toBe("or-ingest");
  });

  it("falls back to openrouterApiKey for every workload the stack has not given its own key", async () => {
    const { stringData } = await load({ [key("openrouterIngestKey")]: "or-ingest" }); // pragma: allowlist secret
    expect(stringData[OPENROUTER_SECRET_KEY.chat]).toBe("or");
    expect(stringData[OPENROUTER_SECRET_KEY.research]).toBe("or");
    expect(stringData[OPENROUTER_SECRET_KEY.ingest]).toBe("or-ingest");
  });
});

describe("the key that creates one key per office", () => {
  const holders = (tiers: Record<string, EnvVar[]>) =>
    Object.keys(tiers).filter((tier) => tiers[tier].some((e) => e.name === "OPENROUTER_MANAGEMENT_KEY"));

  it("reaches the frontend and its jobs alone, with the offices switched on", async () => {
    const { tiers, stringData } = await load({ [key("openrouterManagementKey")]: "or-manage", [key("officeModelKeysFor")]: "org_a" }); // pragma: allowlist secret
    expect(stringData.OPENROUTER_MANAGEMENT_KEY).toBe("or-manage");
    expect(holders(tiers)).toEqual(["frontend", "bff-jobs"]);
    expect(tiers.frontend.find((e) => e.name === "OFFICE_MODEL_KEYS_FOR")?.value).toBe("org_a");
  });

  it("is demanded once an office is switched on", async () => {
    await expect(load({ [key("officeModelKeysFor")]: "all" })).rejects.toThrow("openrouterManagementKey");
  });

  it("is nowhere on a stack that has none", async () => {
    const { tiers, stringData } = await load({});
    expect(stringData).not.toHaveProperty("OPENROUTER_MANAGEMENT_KEY");
    expect(holders(tiers)).toEqual([]);
  });
});

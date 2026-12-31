import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { ciRunnersStackConfig, baseStackConfig } from "../test-support/stack-config";
import { podSecurityViolations } from "../test-support/pod-security";

type Inputs = Record<string, any>;
const RESOURCES: Array<{ type: string; name: string; inputs: Inputs }> = [];

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      RESOURCES.push({ type: args.type, name: args.name, inputs: args.inputs });
      return { id: `${args.name}-id`, state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } } };
    },
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

const RUNNERS_ON_THEIR_OWN_GROUP = {
  ...ciRunnersStackConfig(),
  "grid-oib:ciRunnersNodeGroup": "ci",
  "grid-oib:nodeGroupApp": "staging",
  "grid-oib:nodeGroupData": "staging",
  "grid-oib:nodeGroupBatch": "staging",
};
const BUILDKIT_ON = { ...RUNNERS_ON_THEIR_OWN_GROUP, "grid-oib:ciBuildkitEnabled": "true" };

async function loadWith(values: Record<string, string>) {
  pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...values });
  const { loadConfig } = await import("../config");
  return loadConfig();
}

const refusal = (values: Record<string, string>) => loadWith(values).then(() => "", (e: Error) => e.message);
const ofType = (type: string) => RESOURCES.filter((r) => r.type === type);
const only = (type: string): Inputs => {
  const found = ofType(type);
  if (found.length !== 1) throw new Error(`${found.length} of ${type}`);
  return found[0].inputs;
};

describe("CI builder config", () => {
  it("is off unless asked for", async () => {
    expect((await loadWith({})).ciBuildkit.enabled).toBe(false);
  });

  it("refuses without the runners, its only clients", async () => {
    expect(await refusal({ "grid-oib:ciBuildkitEnabled": "true" })).toMatch(/ciBuildkitEnabled requires grid-oib:ciRunnersEnabled/);
  });

  it("refuses to run beside staging", async () => {
    expect(await refusal({ ...ciRunnersStackConfig(), "grid-oib:ciBuildkitEnabled": "true" })).toMatch(
      /ciBuildkitEnabled requires grid-oib:ciRunnersNodeGroup/,
    );
  });
});

describe("CI builder install", () => {
  let services: unknown[];
  let daemon: Inputs;

  beforeAll(async () => {
    const cfg = await loadWith(BUILDKIT_ON);
    const { installCiBuildkit } = await import("./ci-buildkit");
    const k8s = await import("@pulumi/kubernetes");
    services = installCiBuildkit(cfg.ciBuildkit, cfg.ciRunners, new k8s.Provider("test", {}));
    await new Promise((resolve) => setTimeout(resolve, 200));
    daemon = only("kubernetes:apps/v1:StatefulSet").spec.template.spec;
  });

  it("installs nothing when it is off", async () => {
    const cfg = await loadWith(RUNNERS_ON_THEIR_OWN_GROUP);
    const { installCiBuildkit } = await import("./ci-buildkit");
    const before = RESOURCES.length;
    expect(installCiBuildkit(cfg.ciBuildkit, cfg.ciRunners, undefined as never)).toEqual([]);
    expect(RESOURCES.length).toBe(before);
  });

  it("gives the runners one target: the builder's pods on its port", () => {
    expect(services).toEqual([
      expect.objectContaining({
        target: { namespace: "ci-buildkit", podLabels: { "app.kubernetes.io/name": "buildkitd" }, port: 1234 },
      }),
    ]);
  });

  it("needs exactly seccomp and AppArmor off beyond baseline, and no privileged pod", () => {
    expect(podSecurityViolations("baseline", daemon)).toEqual(["seccomp Unconfined: buildkitd", "AppArmor Unconfined: buildkitd"]);
    expect(daemon.automountServiceAccountToken).toBe(false);
  });

  it("keeps runner pods, which run pull-request code, off its node", () => {
    const [term] = daemon.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution;
    expect(term).toEqual({
      topologyKey: "kubernetes.io/hostname",
      namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "arc-runners" } },
      labelSelector: { matchLabels: { "actions.github.com/scale-set-name": "dev-cluster" } },
    });
  });

  it("lets only runner pods in, and keeps builds off every private address", () => {
    const { spec } = only("kubernetes:networking.k8s.io/v1:NetworkPolicy");
    expect(spec.podSelector).toEqual({});
    expect(spec.ingress).toEqual([
      {
        from: [
          {
            namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "arc-runners" } },
            podSelector: { matchLabels: { "actions.github.com/scale-set-name": "dev-cluster" } },
          },
        ],
        ports: [{ protocol: "TCP", port: 1234 }],
      },
    ]);
    const open = spec.egress.filter((rule: Inputs) => rule.to.some((to: Inputs) => to.ipBlock));
    expect(open).toHaveLength(1);
    expect(open[0].to[0].ipBlock.except).toEqual(expect.arrayContaining(["10.0.0.0/8", "169.254.0.0/16"]));
  });

  it("issues each certificate for one side only, so a server key is no way in", () => {
    const usages = ofType("kubernetes:cert-manager.io/v1:Certificate").map((r) => [r.inputs.spec.secretName, r.inputs.spec.usages]);
    expect(usages).toEqual(expect.arrayContaining([["buildkitd-tls", ["server auth"]], ["buildkit-client-tls", ["client auth"]]]));
  });

  it("keeps cache mounts over the default policy's 512 MB, inside the volume", () => {
    const toml = only("kubernetes:core/v1:ConfigMap").data["buildkitd.toml"];
    expect(toml).toMatch(/gcpolicy\]\]\s+all = true\s+reservedSpace = "40GiB"\s+maxUsedSpace = "80GiB"/);
  });
});

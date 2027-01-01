import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import {
  CI_BUILDKIT_TEST_IMAGE,
  ciReleaseRunnersStackConfig,
  baseStackConfig,
  otherNodeGroupsStackConfig,
} from "../test-support/stack-config";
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

const RELEASE_RUNNERS = { ...ciReleaseRunnersStackConfig(), ...otherNodeGroupsStackConfig() };
const BUILDKIT_ON = { ...RELEASE_RUNNERS, "grid-oib:ciReleaseRunnersBuildkitEnabled": "true" };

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

  it("refuses without the release runners, its only clients", async () => {
    expect(await refusal({ "grid-oib:ciReleaseRunnersBuildkitEnabled": "true" })).toMatch(
      /ciReleaseRunnersBuildkitEnabled requires grid-oib:ciReleaseRunnersEnabled/,
    );
  });

  it.each([
    [{ "grid-oib:ciReleaseRunnersMaxRunners": "4" }, /overcommitted: 4 runners \(24 Gi\).*need 64 Gi/],
    [{ "grid-oib:ciReleaseRunnersNodeMemoryGi": "57" }, /overcommitted.*need 58 Gi/],
    [
      { "grid-oib:ciReleaseRunnersRequestsMemory": "4Gi", "grid-oib:ciReleaseRunnersLimitsMemory": "4Gi" },
      /ciReleaseRunnersRequestsMemory must exceed the builder's 4Gi/,
    ],
  ])("refuses a release machine a build could take a deploy down on: %j", async (config, message) => {
    expect(await refusal({ ...BUILDKIT_ON, ...config })).toMatch(message);
  });

  it("holds the runners alone to the machine too", async () => {
    const config = { ...RELEASE_RUNNERS, "grid-oib:ciReleaseRunnersMaxRunners": "9" };
    expect(await refusal(config)).toMatch(/overcommitted: 9 runners \(54 Gi\), the builder \(0 Gi\)/);
    expect(await refusal({ ...config, "grid-oib:ciReleaseRunnersNodeMemoryGi": "124" })).toBe("");
  });

  it.each(["", "ghcr.io/archos-at/ci-buildkit:latest", `localhost:30500/moby/buildkit@sha256:${"b".repeat(64)}`])(
    "takes no builder image but one pinned by digest from ghcr.io: %j",
    async (image) => {
      expect(await refusal({ ...BUILDKIT_ON, "grid-oib:ciReleaseRunnersBuildkitImage": image })).toMatch(
        /ciReleaseRunnersBuildkitImage must name the builder by digest/,
      );
    },
  );
});

describe("CI builder install", () => {
  let services: unknown[];
  let daemon: Inputs;

  beforeAll(async () => {
    const cfg = await loadWith(BUILDKIT_ON);
    const { installCiBuildkit } = await import("./ci-buildkit");
    const k8s = await import("@pulumi/kubernetes");
    services = installCiBuildkit(cfg.ciBuildkit, cfg.ciReleaseRunners, new k8s.Provider("test", {}), "ci-release");
    await new Promise((resolve) => setTimeout(resolve, 200));
    daemon = only("kubernetes:apps/v1:StatefulSet").spec.template.spec;
  });

  it("asks for less memory than a runner, and stops well short of the machine", () => {
    const [{ resources }] = daemon.containers as Inputs[];
    expect(resources.requests.memory).toBe("4Gi");
    expect(resources.limits.memory).toBe("32Gi");
  });

  it("runs the image the stack pins", () => {
    expect((daemon.containers as Inputs[])[0].image).toBe(CI_BUILDKIT_TEST_IMAGE);
  });

  it("installs nothing when it is off", async () => {
    const cfg = await loadWith(RELEASE_RUNNERS);
    const { installCiBuildkit } = await import("./ci-buildkit");
    const before = RESOURCES.length;
    expect(installCiBuildkit(cfg.ciBuildkit, cfg.ciReleaseRunners, undefined as never, "ci-release")).toEqual([]);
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

  it("keeps builds off every private address", () => {
    const { spec } = only("kubernetes:networking.k8s.io/v1:NetworkPolicy");
    expect(spec.podSelector).toEqual({});
    const open = spec.egress.filter((rule: Inputs) => rule.to.some((to: Inputs) => to.ipBlock));
    expect(open).toHaveLength(1);
    expect(open[0].to[0].ipBlock.except).toEqual(expect.arrayContaining(["10.0.0.0/8", "169.254.0.0/16"]));
    expect(open[0].ports.map((p: Inputs) => p.port)).toEqual([80, 443]);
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

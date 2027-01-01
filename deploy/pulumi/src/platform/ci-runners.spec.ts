import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { CI_RUNNER_TEST_IMAGE as IMAGE, baseStackConfig, ciRunnersStackConfig } from "../test-support/stack-config";

type Inputs = Record<string, unknown>;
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

const ENABLED = ciRunnersStackConfig();
const OWN_GROUP = {
  "grid-oib:ciRunnersNodeGroup": "ci",
  "grid-oib:nodeGroupApp": "staging",
  "grid-oib:nodeGroupData": "staging",
  "grid-oib:nodeGroupBatch": "staging",
};

async function loadWith(values: Record<string, string>): Promise<Error | null> {
  pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...values });
  const { loadConfig } = await import("../config");
  try {
    loadConfig();
    return null;
  } catch (e) {
    return e as Error;
  }
}

const byName = (type: string, name: string): Inputs => {
  const found = RESOURCES.find((r) => r.type === type && r.name === name);
  if (!found) throw new Error(`no ${type} named ${name}`);
  return found.inputs;
};
const resolved = <T>(value: unknown): Promise<T> =>
  pulumi.Output.isInstance(value)
    ? new Promise((resolve) => (value as pulumi.Output<T>).apply(resolve))
    : Promise.resolve(value as T);

describe("CI runner config", () => {
  it("is off unless asked for, and needs nothing then", async () => {
    expect(await loadWith({})).toBeNull();
    const { loadConfig } = await import("../config");
    expect(loadConfig().ciRunners.enabled).toBe(false);
  });

  it("refuses to run a pull request's code without NetworkPolicies", async () => {
    const err = await loadWith({ ...ENABLED, "grid-oib:networkPolicies": "false" });
    expect(err?.message).toMatch(/ciRunnersEnabled requires grid-oib:networkPolicies/);
  });

  it("refuses without the GitHub App the controller registers with", async () => {
    const { "grid-oib:ciRunnersGithubAppPrivateKey": _key, ...withoutKey } = ENABLED;
    expect((await loadWith(withoutKey))?.message).toMatch(/needs the GitHub App/);
  });

  it("refuses a runner image named by tag", async () => {
    const err = await loadWith({ ...ENABLED, "grid-oib:ciRunnersImage": "ghcr.io/archos-at/ci-runner:latest" });
    expect(err?.message).toMatch(/must name the runner image by digest/);
  });

  it("refuses to fill the disk of a node that staging runs on", async () => {
    const onNodeDisk = { ...ENABLED, "grid-oib:ciRunnersScratchOnNodeDisk": "true" };
    expect((await loadWith(onNodeDisk))?.message).toMatch(/ciRunnersScratchOnNodeDisk requires grid-oib:ciRunnersNodeGroup/);
    expect(await loadWith({ ...onNodeDisk, ...OWN_GROUP })).toBeNull();
  });

  it("refuses a group of its own while staging's pods may still land on it", async () => {
    const err = await loadWith({ ...ENABLED, ...OWN_GROUP, "grid-oib:nodeGroupData": "" });
    expect(err?.message).toMatch(/ciRunnersNodeGroup requires grid-oib:nodeGroupData: IPAX cannot taint/);
  });

  it("refuses to mirror an image that is not on the mirrored registry", async () => {
    const elsewhere = `docker.io/library/runner@sha256:${"a".repeat(64)}`;
    const err = await loadWith({ ...ENABLED, "grid-oib:ciRunnersImage": elsewhere, "grid-oib:ciCacheImageMirror": "true" });
    expect(err?.message).toMatch(/ciCacheImageMirror mirrors ghcr\.io/);
  });

  it("refuses a floor above the ceiling", async () => {
    const err = await loadWith({ ...ENABLED, "grid-oib:ciRunnersMinRunners": "9" });
    expect(err?.message).toMatch(/exceeds ciRunnersMaxRunners/);
  });
});

describe("CI runners, rendered", () => {
  beforeAll(async () => {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...ENABLED, ...OWN_GROUP });
    const { loadConfig } = await import("../config");
    const { installArcController, installRunnerSet, PULL_REQUEST_SET } = await import("./ci-runners");
    const k8s = await import("@pulumi/kubernetes");
    const provider = new k8s.Provider("test", {});
    installRunnerSet(PULL_REQUEST_SET, loadConfig().ciRunners, provider, installArcController(provider, false));
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it("pins both charts to one release", async () => {
    const { ARC_CHART_VERSION } = await import("./ci-runners");
    const controller = byName("kubernetes:helm.sh/v3:Release", "arc-controller");
    const scaleSet = byName("kubernetes:helm.sh/v3:Release", "arc-scale-set");
    expect(controller.version).toBe(ARC_CHART_VERSION);
    expect(scaleSet.version).toBe(ARC_CHART_VERSION);
    expect(controller.chart).toMatch(/gha-runner-scale-set-controller$/);
    expect(scaleSet.chart).toMatch(/gha-runner-scale-set$/);
  });

  it("runs the runners in plain mode, without Kubernetes credentials or privilege", async () => {
    const values = await resolved<Record<string, any>>(byName("kubernetes:helm.sh/v3:Release", "arc-scale-set").values);
    expect(values.containerMode).toBeUndefined();
    expect(values.runnerScaleSetName).toBe("dev-cluster");
    expect(values.minRunners).toBe(0);
    expect(values.controllerServiceAccount).toEqual({ namespace: "arc-systems", name: "arc-gha-rs-controller" });
    const spec = values.template.spec;
    expect(spec.automountServiceAccountToken).toBe(false);
    expect(spec.serviceAccountName).toBeUndefined();
    expect(spec.securityContext).toMatchObject({ runAsNonRoot: true, runAsUser: 1001 });
    expect(spec.nodeSelector).toEqual({ "k8s.at/node-group": "ci" });
    const [runner] = spec.containers;
    expect(spec.containers).toHaveLength(1);
    expect(runner.image).toBe(IMAGE);
    expect(runner.securityContext).toEqual({ allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } });
    expect(spec.volumes.map((v: any) => Object.keys(v).filter((k) => k !== "name"))).toEqual([["emptyDir"], ["ephemeral"]]);
    const scratch = spec.volumes.find((v: any) => v.name === "scratch").ephemeral.volumeClaimTemplate.spec;
    expect(scratch.storageClassName).toBe(baseStackConfig()["grid-oib:storageClass"]);
  });

  it("keeps a job's files on the node's own disk when asked, up to the same size", async () => {
    pulumi.runtime.setAllConfig({
      ...baseStackConfig(),
      ...ENABLED,
      ...OWN_GROUP,
      "grid-oib:ciRunnersScratchOnNodeDisk": "true",
      "grid-oib:ciRunnersScratchSize": "8Gi",
    });
    const { loadConfig } = await import("../config");
    const { scaleSetValues } = await import("./ci-runners");
    const { spec } = scaleSetValues(loadConfig().ciRunners, "arc-github-app").template as { spec: any };
    expect(spec.volumes).toContainEqual({ name: "scratch", emptyDir: { sizeLimit: "8Gi" } });
    expect(spec.containers[0].resources.requests["ephemeral-storage"]).toBe("5Gi");
    const scratchMounts = spec.containers[0].volumeMounts.filter((m: any) => m.name === "scratch");
    expect(scratchMounts.map((m: any) => m.mountPath)).toEqual(["/home/runner/_work", "/home/runner/.cache", "/home/runner/.npm", "/tmp"]);
  });

  it("spreads over staging's nodes, but packs a group of its own so its spare nodes empty and are removed", async () => {
    const { loadConfig } = await import("../config");
    const { scaleSetValues } = await import("./ci-runners");
    const placement = (values: Record<string, string>) => {
      pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...ENABLED, ...values });
      return (scaleSetValues(loadConfig().ciRunners, "arc-github-app").template as { spec: any }).spec;
    };
    const runner = { matchLabels: { "actions.github.com/scale-set-name": "dev-cluster" } };
    expect(placement({}).topologySpreadConstraints).toEqual([expect.objectContaining({ maxSkew: 1, labelSelector: runner })]);
    const own = placement(OWN_GROUP);
    expect(own.topologySpreadConstraints).toBeUndefined();
    expect(own.affinity.podAffinity.preferredDuringSchedulingIgnoredDuringExecution).toEqual([
      { weight: 100, podAffinityTerm: { topologyKey: "kubernetes.io/hostname", labelSelector: runner } },
    ]);
  });

  it("yields to staging: a runner never preempts, and any staging pod may evict it", () => {
    const priority = byName("kubernetes:scheduling.k8s.io/v1:PriorityClass", "ci-runner");
    expect(priority.value).toBeLessThan(0);
    expect(priority.preemptionPolicy).toBe("Never");
    expect(priority.globalDefault).toBe(false);
  });

  it("runs as many pytest workers as the runner has CPUs, not the node", async () => {
    const values = await resolved<Record<string, any>>(byName("kubernetes:helm.sh/v3:Release", "arc-scale-set").values);
    const [runner] = values.template.spec.containers;
    expect(runner.env).toContainEqual({ name: "PYTEST_XDIST_AUTO_NUM_WORKERS", value: "3" });
    expect(runner.env).toContainEqual({ name: "RLS_CHECK_WORKERS", value: "3" });
    const { wholeCores } = await import("./ci-runners");
    expect([wholeCores("3"), wholeCores("2500m"), wholeCores("500m")]).toEqual([3, 2, 1]);
    expect(() => wholeCores("lots")).toThrow(/not a CPU quantity/);
  });

  it("keeps the GitHub App key out of the Helm release's values", async () => {
    const values = await resolved<Record<string, any>>(byName("kubernetes:helm.sh/v3:Release", "arc-scale-set").values);
    expect(await resolved(values.githubConfigSecret)).toBe("arc-github-app");
    expect(values.githubConfigUrl).toBe("https://github.com/archos-at/archos");
    expect(JSON.stringify(values)).not.toContain("PRIVATE KEY");
  });

  it("lets the runners reach the internet and DNS, and nothing private", async () => {
    const { CLUSTER_PRIVATE_RANGES } = await import("./ci-runners");
    const policy = byName("kubernetes:networking.k8s.io/v1:NetworkPolicy", "arc-runners-isolation").spec as any;
    expect(policy.podSelector).toEqual({});
    expect(policy.policyTypes).toEqual(["Ingress", "Egress"]);
    expect(policy.ingress).toEqual([]);
    const blocks = policy.egress.flatMap((rule: any) => rule.to.filter((to: any) => to.ipBlock).map((to: any) => to.ipBlock));
    expect(blocks).toEqual([{ cidr: "0.0.0.0/0", except: CLUSTER_PRIVATE_RANGES }]);
    for (const range of ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"]) {
      expect(CLUSTER_PRIVATE_RANGES).toContain(range);
    }
    const named = policy.egress.filter((rule: any) => !rule.to.some((to: any) => to.ipBlock));
    expect(named).toEqual([
      {
        to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
        ports: [
          { protocol: "UDP", port: 53 },
          { protocol: "TCP", port: 53 },
        ],
      },
    ]);
  });

  it("opens one port to each in-cluster service a runner is given, and prepares the runner for it", async () => {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...ENABLED, "grid-oib:ciCacheImageMirror": "true" });
    const { loadConfig } = await import("../config");
    const { installArcController, installRunnerSet, scaleSetValues, PULL_REQUEST_SET } = await import("./ci-runners");
    const k8s = await import("@pulumi/kubernetes");
    const services = [
      { resources: [], target: { namespace: "one", podLabels: { app: "a" }, port: 3000 }, beforeRun: "export A=1" },
      { resources: [], target: { namespace: "two", podLabels: { app: "b" }, port: 1234 } },
    ];

    const [runner] = (scaleSetValues(loadConfig().ciRunners, "arc-github-app", services).template as { spec: any }).spec.containers;
    expect(runner.command).toEqual(["bash", "-ceu", "export A=1\nexec eatmydata /home/runner/run.sh"]);
    expect(runner.image).toBe(IMAGE.replace("ghcr.io/", "localhost:30500/"));

    RESOURCES.length = 0;
    const provider = new k8s.Provider("test-services", {});
    installRunnerSet(PULL_REQUEST_SET, loadConfig().ciRunners, provider, installArcController(provider, false), services);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const { egress } = byName("kubernetes:networking.k8s.io/v1:NetworkPolicy", "arc-runners-isolation").spec as any;
    expect(egress.slice(2)).toEqual([
      {
        to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "one" } }, podSelector: { matchLabels: { app: "a" } } }],
        ports: [{ protocol: "TCP", port: 3000 }],
      },
      {
        to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "two" } }, podSelector: { matchLabels: { app: "b" } } }],
        ports: [{ protocol: "TCP", port: 1234 }],
      },
    ]);
  });

  it("holds both namespaces to the Baseline Pod Security Standard", () => {
    for (const name of ["arc-systems", "arc-runners"]) {
      const labels = (byName("kubernetes:core/v1:Namespace", `${name}-ns`).metadata as any).labels;
      expect(labels["pod-security.kubernetes.io/enforce"], name).toBe("baseline");
    }
  });
});

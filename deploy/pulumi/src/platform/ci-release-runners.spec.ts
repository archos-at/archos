import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import {
  CI_RUNNER_TEST_IMAGE as IMAGE,
  baseStackConfig,
  ciReleaseRunnersStackConfig,
  ciRunnersStackConfig,
  otherNodeGroupsStackConfig,
} from "../test-support/stack-config";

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

const ON = { ...ciReleaseRunnersStackConfig(), ...otherNodeGroupsStackConfig() };
const BESIDE_PULL_REQUEST_RUNNERS = { ...ciRunnersStackConfig(), "grid-oib:ciRunnersNodeGroup": "ci", ...ON };

async function loadWith(values: Record<string, string>) {
  pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...values });
  const { loadConfig } = await import("../config");
  return loadConfig();
}

const refusal = (values: Record<string, string>) => loadWith(values).then(() => "", (e: Error) => e.message);
const without = (key: string) => Object.fromEntries(Object.entries(ON).filter(([k]) => k !== `grid-oib:${key}`));

describe("release runner config", () => {
  it("is off unless asked for, and needs nothing then", async () => {
    expect((await loadWith({})).ciReleaseRunners.enabled).toBe(false);
  });

  it("is off on both stacks", async () => {
    const { stackFileConfig } = await import("../test-support/render-stack");
    for (const stack of ["dev", "prod"] as const) {
      expect(Object.keys(stackFileConfig(stack)).filter((k) => k.startsWith("grid-oib:ciReleaseRunners")), stack).toEqual([]);
    }
  });

  it("registers as dev-release with the organization, one warm runner and few more", async () => {
    const { ciReleaseRunners: release } = await loadWith(ON);
    expect(release).toMatchObject({
      scaleSetName: "dev-release",
      githubConfigUrl: "https://github.com/archos-at",
      runnerGroup: "release",
      nodeGroup: "ci-release",
      minRunners: 1,
      maxRunners: 3,
    });
    expect(release.resources.requests.memory).toBe(release.resources.limits.memory);
  });

  it.each([
    [{ ...ON, "grid-oib:networkPolicies": "false" }, /ciReleaseRunnersEnabled requires grid-oib:networkPolicies/],
    [without("ciReleaseRunnersGithubAppPrivateKey"), /needs the GitHub App/],
    [{ ...ON, "grid-oib:ciReleaseRunnersImage": "ghcr.io/archos-at/ci-runner:latest" }, /by digest/],
    [{ ...ON, "grid-oib:ciReleaseRunnersImage": `localhost:30500/archos-at/ci-runner@sha256:${"a".repeat(64)}` }, /from ghcr.io itself/],
    [without("ciReleaseRunnersNodeGroup"), /requires grid-oib:ciReleaseRunnersNodeGroup/],
    [{ ...BESIDE_PULL_REQUEST_RUNNERS, "grid-oib:ciReleaseRunnersNodeGroup": "ci" }, /is also grid-oib:ciRunnersNodeGroup/],
    [{ ...ON, "grid-oib:ciReleaseRunnersNodeGroup": "staging" }, /is also grid-oib:nodeGroupApp/],
    [{ ...ON, "grid-oib:nodeGroupData": "" }, /requires grid-oib:nodeGroupData: a pod without/],
    [{ ...BESIDE_PULL_REQUEST_RUNNERS, "grid-oib:ciRunnersNodeGroup": "staging" }, /must not be grid-oib:nodeGroupApp/],
    [{ ...ciRunnersStackConfig(), ...ON }, /requires grid-oib:ciRunnersNodeGroup: a pod without/],
    [without("ciReleaseRunnersRunnerGroup"), /runner group other than the default/],
    [{ ...ON, "grid-oib:ciReleaseRunnersRunnerGroup": "Default" }, /runner group other than the default/],
    [{ ...ON, "grid-oib:ciReleaseRunnersGithubConfigUrl": "https://github.com/archos-at/archos" }, /organization's URL/],
    [{ ...BESIDE_PULL_REQUEST_RUNNERS, "grid-oib:ciRunnersScaleSetName": "dev-release" }, /must not be "dev-release"/],
    [{ ...ON, "grid-oib:ciReleaseRunnersMinRunners": "4" }, /exceeds ciReleaseRunnersMaxRunners/],
    [{ ...ON, "grid-oib:ciReleaseRunnersMaxRunners": "0" }, /ciReleaseRunnersMaxRunners must be a whole number/],
  ])("refuses %#", async (config, message) => {
    expect(await refusal(config)).toMatch(message);
  });

  it("takes the pull-request runners beside it, each on a group of its own", async () => {
    expect(await refusal(BESIDE_PULL_REQUEST_RUNNERS)).toBe("");
  });
});

describe("release runners, rendered", () => {
  let values: Inputs;
  let protectedByName: Map<string, boolean | undefined>;
  const named = (type: string, name: string): Inputs => {
    const found = RESOURCES.find((r) => r.type === type && r.name === name);
    if (!found) throw new Error(`no ${type} named ${name}`);
    return found.inputs;
  };
  const policy = () => named("kubernetes:networking.k8s.io/v1:NetworkPolicy", "arc-release-isolation").spec;

  beforeAll(async () => {
    const cfg = await loadWith({
      ...BESIDE_PULL_REQUEST_RUNNERS,
      "grid-oib:ciCacheEnabled": "true",
      "grid-oib:ciCacheImageMirror": "true",
      "grid-oib:ciReleaseRunnersBuildkitEnabled": "true",
    });
    protectedByName = new Map();
    const { installArcController } = await import("./ci-runners");
    const { installCiReleaseRunners } = await import("./ci-release-runners");
    const k8s = await import("@pulumi/kubernetes");
    await pulumi.runtime.runInPulumiStack(async () => {
      pulumi.runtime.registerStackTransformation(({ name, opts }) => {
        protectedByName.set(name, opts.protect);
        return undefined;
      });
      const provider = new k8s.Provider("test", {});
      installCiReleaseRunners(cfg.ciReleaseRunners, cfg.ciBuildkit, provider, installArcController(provider, true), []);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const release = named("kubernetes:helm.sh/v3:Release", "arc-release-scale-set");
    values = await new Promise((resolve) => pulumi.output(release.values).apply(resolve));
  });

  it("installs the scale set in its own namespace, in its runner group, with its own copy of the App", async () => {
    const { ARC_CHART_VERSION } = await import("./ci-runners");
    expect(named("kubernetes:helm.sh/v3:Release", "arc-release-scale-set").version).toBe(ARC_CHART_VERSION);
    expect(named("kubernetes:helm.sh/v3:Release", "arc-release-scale-set")).toMatchObject({ name: "dev-release", namespace: "arc-release" });
    expect(values).toMatchObject({ runnerScaleSetName: "dev-release", runnerGroup: "release", githubConfigUrl: "https://github.com/archos-at" });
    expect(named("kubernetes:core/v1:Secret", "arc-release-github-app").metadata).toEqual({ name: "arc-github-app", namespace: "arc-release" });
    expect(JSON.stringify(values)).not.toContain("PRIVATE KEY");
  });

  it("hardens its pods as the pull-request runners are, on its own node group", () => {
    const { spec, metadata } = values.template;
    expect(spec.nodeSelector).toEqual({ "k8s.at/node-group": "ci-release" });
    expect(spec.automountServiceAccountToken).toBe(false);
    expect(spec.securityContext).toMatchObject({ runAsNonRoot: true, runAsUser: 1001, seccompProfile: { type: "RuntimeDefault" } });
    expect(spec.priorityClassName).toBe("ci-release");
    expect(metadata.annotations).toEqual({ "cluster-autoscaler.kubernetes.io/safe-to-evict": "false" });
    const [runner] = spec.containers;
    expect(spec.containers).toHaveLength(1);
    expect(runner.image).toBe(IMAGE);
    expect(runner.securityContext).toEqual({ allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } });
  });

  it("runs the job guard before a job's first step, with the debugger unable to load", () => {
    const { spec } = values.template;
    const [runner] = spec.containers;
    const { data } = named("kubernetes:core/v1:ConfigMap", "arc-release-job-guard");
    expect(spec.volumes).toContainEqual({ name: "files", configMap: { name: "job-guard" } });
    const hook = runner.env.find((entry: any) => entry.name === "ACTIONS_RUNNER_HOOK_JOB_STARTED").value;
    const dir = runner.volumeMounts.find((mount: any) => mount.name === "files" && !mount.subPath);
    expect(dir.readOnly).toBe(true);
    expect(data[hook.slice(`${dir.mountPath}/`.length)]).toContain('kill -KILL "$PPID"');
    const debuggerMount = runner.volumeMounts.find((mount: any) => mount.mountPath.endsWith("DevTunnels.Connections.dll"));
    expect(debuggerMount).toMatchObject({ name: "files", readOnly: true });
    expect(data[debuggerMount.subPath]).toBe("");
  });

  it("never reads or writes what a pull request's job can write, and pulls past their mirror", () => {
    expect(RESOURCES.filter((r) => JSON.stringify(r.inputs).includes("ci-cache"))).toEqual([]);
    expect(values.template.spec.containers[0].command).toEqual(["eatmydata", "/home/runner/run.sh"]);
  });

  it("is not preempted by the default-priority pods that may land on its node", () => {
    const priority = named("kubernetes:scheduling.k8s.io/v1:PriorityClass", "arc-release-priority");
    expect(priority.value).toBeGreaterThan(0);
    expect(priority.preemptionPolicy).toBe("Never");
  });

  it("takes no ingress, and reaches in the cluster only DNS, the builder and the edge", () => {
    expect(policy().ingress).toEqual([]);
    const inCluster = policy()
      .egress.flatMap((rule: any) => rule.to)
      .filter((to: any) => to.namespaceSelector)
      .map((to: any) => to.namespaceSelector.matchLabels["kubernetes.io/metadata.name"]);
    expect(inCluster).toEqual(["kube-system", "envoy-gateway-system", "ci-buildkit"]);
  });

  it("protects what a running job depends on from the deploy that runs on it", () => {
    for (const name of ["arc-systems-ns", "arc-controller", "arc-release-ns", "arc-release-isolation", "arc-release-job-guard", "arc-release-scale-set"]) {
      expect(protectedByName.get(name), name).toBe(true);
    }
    expect(protectedByName.get("arc-release-github-app"), "a rotated key replaces the Secret").toBeUndefined();
  });

  // A new major or minor makes the controller delete every scale set, which Helm does not put back.
  it("stays on the ARC minor its upgrade steps were written for", async () => {
    const { ARC_CHART_VERSION } = await import("./ci-runners");
    expect(ARC_CHART_VERSION, 'follow "Upgrade ARC" in docs/deployment/ci-release-runners.md, then move this').toMatch(/^0\.15\./);
  });

  it("lets only release runners into the builder, on the release machine", () => {
    const ingress = named("kubernetes:networking.k8s.io/v1:NetworkPolicy", "buildkitd-isolation").spec.ingress;
    expect(ingress).toEqual([
      {
        from: [
          {
            namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "arc-release" } },
            podSelector: { matchLabels: { "actions.github.com/scale-set-name": "dev-release" } },
          },
        ],
        ports: [{ protocol: "TCP", port: 1234 }],
      },
    ]);
    const daemon = named("kubernetes:apps/v1:StatefulSet", "buildkitd").spec.template.spec;
    expect(daemon.nodeSelector).toEqual({ "k8s.at/node-group": "ci-release" });
    expect(daemon.priorityClassName).toBe("ci-release");
  });
});

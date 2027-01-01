import { describe, it, expect, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as pulumi from "@pulumi/pulumi";
import { type Rendered, captureResources, renderProgram } from "./src/test-support/render-stack";
import { baseStackConfig, ciRunnersStackConfig } from "./src/test-support/stack-config";

const RESOURCES = captureResources();
const SNAPSHOT = join(__dirname, "src/test-support/pull-request-runners.snapshot.json");
const PULL_REQUEST_NAMESPACES = ["arc-systems", "arc-runners", "ci-cache"];

const PULL_REQUEST_RUNNERS = {
  ...baseStackConfig(),
  ...ciRunnersStackConfig(),
  "grid-oib:ciRunnersGithubAppPrivateKey": "not-a-key", // pragma: allowlist secret
  "grid-oib:ciRunnersNodeGroup": "ci",
  "grid-oib:nodeGroupApp": "staging",
  "grid-oib:nodeGroupData": "staging",
  "grid-oib:nodeGroupBatch": "staging",
  "grid-oib:ciCacheEnabled": "true",
  "grid-oib:ciCacheImageMirror": "true",
};

async function render(config: Record<string, string>): Promise<Rendered[]> {
  RESOURCES.length = 0;
  pulumi.runtime.setAllConfig(config);
  vi.resetModules();
  await renderProgram(() => import("./index"));
  return [...RESOURCES];
}

const namespaceOf = (r: Rendered): string => r.inputs.metadata?.namespace ?? r.inputs.namespace ?? r.inputs.metadata?.name;
const pullRequestRunners = (resources: Rendered[]) =>
  resources
    .filter((r) => PULL_REQUEST_NAMESPACES.includes(namespaceOf(r)) || r.name === "ci-runner")
    .sort((a, b) => `${a.type}/${a.name}`.localeCompare(`${b.type}/${b.name}`));

let withBoth: Promise<Rendered[]> | undefined;
async function renderBoth(): Promise<Rendered[]> {
  const { ciReleaseRunnersStackConfig } = await import("./src/test-support/stack-config");
  return (withBoth ??= render({
    ...ciReleaseRunnersStackConfig(),
    ...PULL_REQUEST_RUNNERS,
    "grid-oib:ciReleaseRunnersBuildkitEnabled": "true",
  }));
}

describe("the pull-request runners", () => {
  // A resource's type and name are its URN: a change to either replaces it in the cluster.
  it("render under the same names and with the same values", async () => {
    const rendered = JSON.parse(JSON.stringify(pullRequestRunners(await render(PULL_REQUEST_RUNNERS))));
    if (process.env.PR_RUNNERS_SNAPSHOT === "write") writeFileSync(SNAPSHOT, JSON.stringify(rendered, null, 2) + "\n");
    expect(
      rendered,
      "for a deliberate change to the pull-request runners: PR_RUNNERS_SNAPSHOT=write npx vitest run index-ci-runners.spec.ts",
    ).toEqual(JSON.parse(readFileSync(SNAPSHOT, "utf8")));
  }, 120_000);

  it("are untouched by the release runners beside them", async () => {
    const alone = pullRequestRunners(await render(PULL_REQUEST_RUNNERS));
    const beside = await renderBoth();
    expect(beside.map(namespaceOf)).toContain("arc-release");
    expect(pullRequestRunners(beside)).toEqual(alone);
  }, 240_000);

  it("never run the controller or a listener, which hold the App key, beside their jobs", async () => {
    const releases = (await renderBoth()).filter((r) => r.type === "kubernetes:helm.sh/v3:Release");
    const values = (name: string) => releases.find((r) => r.name === name)!.inputs.values;
    expect(values("arc-controller").nodeSelector).toEqual({ "k8s.at/node-group": "staging" });
    for (const name of ["arc-scale-set", "arc-release-scale-set"]) {
      expect(values(name).listenerTemplate.spec.nodeSelector, name).toEqual({
        "kubernetes.io/os": "linux",
        "k8s.at/node-group": "staging",
      });
    }
  }, 120_000);

  it("are all there is until a stack switches the release runners on", async () => {
    const off = await render(PULL_REQUEST_RUNNERS);
    expect(off.map(namespaceOf).filter((n) => n === "arc-release" || n === "ci-buildkit")).toEqual([]);
  }, 120_000);
});

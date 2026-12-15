import { describe, it, expect, beforeAll, vi } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { captureResources, renderProgram, stackConfig, type Rendered } from "./src/test-support/render-stack";

const RESOURCES = captureResources();

async function untilResourcesRegisteredInsideAppliesArrive(): Promise<void> {
  for (let seen = -1; seen !== RESOURCES.length; ) {
    seen = RESOURCES.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function render(config: Record<string, string>): Promise<Map<string, string>> {
  RESOURCES.length = 0;
  pulumi.runtime.setAllConfig(config);
  vi.resetModules();
  await renderProgram(() => import("./index"));
  await untilResourcesRegisteredInsideAppliesArrive();
  return new Map(RESOURCES.map((r: Rendered) => [`${r.type}/${r.name}`, JSON.stringify(r.inputs)]));
}

const FIX =
  "a value that moves with every commit reached these resources, so every deploy rolls them. " +
  "Derive it from what the resource runs (an image digest, a hash of its files), never from imageTag or the deploy commit";

const SERVICES = ["backend", "frontend", "web", "cms", "code-runner", "browser-renderer", "files", "gotenberg"];
const digest = (service: string, build: string) => `sha256:${Buffer.from(`${service}${build}`).toString("hex").padEnd(64, "0").slice(0, 64)}`;
const ref = (service: string, build: string) => `ghcr.io/archos-at/${service}@${digest(service, build)}`;

function deployYmlConfigFor(commit: string, builds: Record<string, string>): Record<string, string> {
  return {
    ...stackConfig("dev"),
    "grid-oib:cmsEnabled": "true",
    "grid-oib:codeRunnerEnabled": "true",
    "grid-oib:browserRendererEnabled": "true",
    "grid-oib:imageTag": `sha-${commit}`,
    "grid-oib:backendImage": ref("backend", builds.backend),
    "grid-oib:frontendImage": ref("frontend", builds.frontend),
    "grid-oib:webImage": ref("web", builds.web),
    "grid-oib:cmsImage": ref("cms", builds.cms),
    "grid-oib:codeRunnerImage": ref("code-runner", builds["code-runner"]),
    "grid-oib:browserRendererImage": ref("browser-renderer", builds["browser-renderer"]),
    "grid-oib:filesImage": ref("files", builds.files),
    "grid-oib:gotenbergImage": ref("gotenberg", builds.gotenberg),
    "grid-oib:posthogReleaseId": `release-${builds.backend}`,
    "grid-oib:imageCommits": JSON.stringify(builds),
  };
}

const ONE = "1".repeat(40);
const TWO = "2".repeat(40);
const THREE = "3".repeat(40);
const built = (commit: string) => Object.fromEntries(SERVICES.map((s) => [s, commit]));

const differing = (a: Map<string, string>, b: Map<string, string>) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

describe("a deploy changes only what changed", () => {
  let first: Map<string, string>;
  let nothingRebuilt: Map<string, string>;
  let backendRebuilt: Map<string, string>;

  beforeAll(async () => {
    first = await render(deployYmlConfigFor(ONE, built(ONE)));
    nothingRebuilt = await render(deployYmlConfigFor(TWO, built(ONE)));
    backendRebuilt = await render(deployYmlConfigFor(THREE, { ...built(ONE), backend: THREE }));
  }, 240_000);

  it("renders every resource the same for a commit that rebuilt no image", () => {
    expect(first.size).toBeGreaterThan(100);
    expect(differing(first, nothingRebuilt), FIX).toEqual([]);
  });

  it("rolls the backend's workloads when the backend image moves, and leaves the CMS and website alone", () => {
    const moved = differing(first, backendRebuilt);
    expect(moved).toContain("kubernetes:apps/v1:Deployment/api");
    expect(moved.filter((k) => /\/(cms|web)$/.test(k))).toEqual([]);
  });
});

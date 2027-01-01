import { describe, it, expect, beforeAll, vi } from "vitest";
import type * as pulumi from "@pulumi/pulumi";
import { UPSTREAM_SOAK_EXEMPT } from "./policy/exemptions";
import { violations } from "./policy/violations.fixture";
import { LEGACY_PROJECT } from "./src/names";
import { planDevStack } from "./src/test-support/dev-stack";
import { type Rendered, captureResources } from "./src/test-support/render-stack";
import { ciReleaseRunnersStackConfig, forProject } from "./src/test-support/stack-config";

const RESOURCES: Rendered[] = captureResources("dev");

const WORKLOAD = /:(Deployment|StatefulSet|DaemonSet)$/;

const OFF_BY_DEFAULT = vi.hoisted(() => new Map<string, boolean>());

vi.mock("./src/config/readers", async (original) => {
  const readers = await original<typeof import("./src/config/readers")>();
  return {
    ...readers,
    bool: (cfg: pulumi.Config, key: string, fallback: boolean) => {
      const on = readers.bool(cfg, key, fallback);
      if (!fallback && key.endsWith("Enabled")) OFF_BY_DEFAULT.set(key, on);
      return on;
    },
  };
});

const SWITCHES_WITHOUT_A_WORKLOAD = [
  "auditLogsEnabled",
  "backgroundWorkPgBackupsEnabled",
  "cmsPgBackupsEnabled",
  "pgBackupsEnabled",
];

type Manifest = { apiVersion?: string; kind?: string; metadata?: { name?: string } };

function planned(): Rendered[] {
  const fromManifests = RESOURCES.filter((r) => Array.isArray(r.inputs.objs))
    .flatMap((r) => r.inputs.objs as Manifest[])
    .map((o) => ({ type: `kubernetes:${o.apiVersion}:${o.kind}`, name: o.metadata?.name ?? "<unnamed>", inputs: o }));
  return [...RESOURCES, ...fromManifests];
}

describe("the dev stack's plan against the policy pack the deploy runs", () => {
  beforeAll(async () => {
    const release = { ...ciReleaseRunnersStackConfig(), "grid-oib:ciReleaseRunnersBuildkitEnabled": "true" };
    await planDevStack({
      ...forProject(release, LEGACY_PROJECT),
      [`${LEGACY_PROJECT}:imageTag`]: `sha-${"0".repeat(40)}`,
    });
  }, 120_000);

  it("builds the workloads", () => {
    expect(planned().filter((r) => WORKLOAD.test(r.type)).length).toBeGreaterThan(10);
  });

  it("plans every workload that is off by default, so none meets these rules first on the day it is switched on", () => {
    const off = [...OFF_BY_DEFAULT].filter(([, on]) => !on).map(([key]) => key);

    expect(OFF_BY_DEFAULT.size).toBeGreaterThan(5);
    expect(off.sort(), "switch it on in Pulumi.dev.yaml").toEqual(SWITCHES_WITHOUT_A_WORKLOAD);
  });

  it("has nothing a mandatory rule refuses", () => {
    expect(planned().flatMap((r) => violations(r))).toEqual([]);
  });

  it("exempts only the Deployments of the release manifests it references", () => {
    const exempt = Object.keys(UPSTREAM_SOAK_EXEMPT);
    const referenced = RESOURCES.filter((r) => r.type === "kubernetes:yaml/v2:ConfigFile" && /^https:/.test(r.inputs.file))
      .map((r) => r.name);

    expect(exempt).toEqual(["rabbitmq-cluster-operator"]);
    expect(referenced).toEqual(exempt);
  });
});

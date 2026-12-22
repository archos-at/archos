import { describe, it, expect, beforeAll } from "vitest";
import { UPSTREAM_SOAK_EXEMPT } from "./policy/exemptions";
import { violations } from "./policy/violations.fixture";
import { LEGACY_PROJECT } from "./src/names";
import { type PlannedResource, mockDevStack, planDevStack } from "./src/test-support/dev-stack";

const RESOURCES: PlannedResource[] = mockDevStack();

const WORKLOAD = /:(Deployment|StatefulSet|DaemonSet)$/;

type Manifest = { apiVersion?: string; kind?: string; metadata?: { name?: string } };

function planned(): PlannedResource[] {
  const fromManifests = RESOURCES.filter((r) => Array.isArray(r.inputs.objs))
    .flatMap((r) => r.inputs.objs as Manifest[])
    .map((o) => ({ type: `kubernetes:${o.apiVersion}:${o.kind}`, name: o.metadata?.name ?? "<unnamed>", inputs: o }));
  return [...RESOURCES, ...fromManifests];
}

describe("the dev stack's plan against the policy pack the deploy runs", () => {
  beforeAll(async () => {
    await planDevStack({ [`${LEGACY_PROJECT}:imageTag`]: `sha-${"0".repeat(40)}` });
  }, 120_000);

  it("builds the workloads", () => {
    expect(planned().filter((r) => WORKLOAD.test(r.type)).length).toBeGreaterThan(10);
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

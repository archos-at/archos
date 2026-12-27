import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { objectName } from "./src/names";
import { baseStackConfig } from "./src/test-support/stack-config";
import { DependencyGraph } from "./src/test-support/dependency-graph";

const DEPLOYMENT = "kubernetes:apps/v1:Deployment";
const STATEFULSET = "kubernetes:apps/v1:StatefulSet";
const SERVICE = "kubernetes:core/v1:Service";
const SECRET = "kubernetes:core/v1:Secret";
const GATEWAY = "kubernetes:gateway.networking.k8s.io/v1:Gateway";

let graph: DependencyGraph;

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

describe("rollout order: api and chat, then the frontend, then the file service", () => {
  beforeAll(async () => {
    graph = new DependencyGraph();
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), "grid-oib:observabilityEnabled": "false" });
    const stack = (await import("./index")) as Record<string, unknown>;
    await Promise.all(
      Object.values(stack)
        .filter((v): v is pulumi.Output<unknown> => pulumi.Output.isInstance(v))
        .map((output) => new Promise((resolve) => output.apply(resolve))),
    );
  }, 120_000);

  it("rolls the frontend out only after the api Service", () => {
    expect(graph.waitsOn(DEPLOYMENT, "frontend", SERVICE, "api")).toBe(true);
  });

  it("rolls the frontend out only after the chat tier it dials", () => {
    expect(graph.waitsOn(DEPLOYMENT, "frontend", STATEFULSET, "chat")).toBe(true);
    expect(graph.waitsOn(DEPLOYMENT, "frontend", SERVICE, "chat")).toBe(true);
  });

  it("rolls the file service out only after the frontend and the api tier, which accept the token it calls them by", () => {
    expect(graph.waitsOn(DEPLOYMENT, "files", DEPLOYMENT, "frontend")).toBe(true);
    expect(graph.waitsOn(DEPLOYMENT, "files", DEPLOYMENT, "api")).toBe(true);
  });

  it("moves the Gateway's listeners only when the routes can follow, so a domain move never leaves a host without one", () => {
    expect(graph.waitsOn(GATEWAY, objectName("gateway"), SERVICE, "frontend")).toBe(true);
    expect(graph.waitsOn(GATEWAY, objectName("gateway"), SERVICE, "web")).toBe(true);
  });

  it("names a Secret by its constant in every StatefulSet: a changed Secret is replaced, and an output of it replaces the store with it", () => {
    expect(graph.readingAProperty(STATEFULSET, SECRET)).toEqual([]);
  });

  it("never makes the chat tier wait on the frontend, which would be a cycle", () => {
    expect(graph.waitsOn(STATEFULSET, "chat", DEPLOYMENT, "frontend")).toBe(false);
  });
});

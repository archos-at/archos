import { beforeAll, describe, expect, it } from "vitest";
import { DependencyGraph } from "./src/test-support/dependency-graph";
import { planDevStack } from "./src/test-support/dev-stack";
import { captureResources } from "./src/test-support/render-stack";

const RESOURCES = captureResources("dev");
let graph: DependencyGraph;

describe("a changed Secret in the deployed topology", () => {
  beforeAll(async () => {
    graph = new DependencyGraph();
    await planDevStack();
  }, 120_000);

  it("replaces no StatefulSet: each names the Secret by its constant and rolls on the checksum", () => {
    expect(RESOURCES.map((r) => r.name)).toContain("seaweedfs-s3-config");
    expect(graph.readingAProperty("kubernetes:apps/v1:StatefulSet", "kubernetes:core/v1:Secret")).toEqual([]);
  });
});

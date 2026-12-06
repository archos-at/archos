import { describe, it, expect } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { loadImages, pullPolicyFor } from "./images";

pulumi.runtime.setMocks({ newResource: (args) => ({ id: args.name, state: args.inputs }), call: () => ({}) }, "grid-oib", "test", false);

const load = (config: Record<string, string>) => {
  pulumi.runtime.setAllConfig(Object.fromEntries(Object.entries(config).map(([k, v]) => [`grid-oib:${k}`, v])));
  return loadImages(new pulumi.Config("grid-oib"));
};

describe("loadImages", () => {
  it("reads the commit each digest-pinned image was built at", () => {
    const commits = { backend: "a".repeat(40), cms: "b".repeat(40) };
    expect(load({ imageCommits: JSON.stringify(commits) }).commits).toEqual(commits);
    expect(load({}).commits).toEqual({});
  });

  it("refuses a commit that is not 40 hex, which the downgrade guard could not compare", () => {
    expect(() => load({ imageCommits: JSON.stringify({ backend: "sha-abc" }) })).toThrow(/imageCommits.backend/);
  });

  it("pulls a digest-pinned image only when the node lacks it", () => {
    expect(pullPolicyFor(`ghcr.io/archos-at/backend@sha256:${"0".repeat(64)}`)).toBe("IfNotPresent");
  });
});

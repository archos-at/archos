import { describe, it, expect, afterEach } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { storageClass } from "./storage-class";

pulumi.runtime.setMocks({ newResource: (args) => ({ id: args.name, state: args.inputs }), call: () => ({}) }, "grid-oib", "test", false);

const withConfig = (config: Record<string, string>) => pulumi.runtime.setAllConfig(config);
const cfg = () => new pulumi.Config("grid-oib");

describe("storageClass", () => {
  afterEach(() => withConfig({}));

  it("passes a class the provider offers", () => {
    withConfig({ "grid-oib:storageClass": "premium" });
    expect(storageClass(cfg(), "storageClass")).toBe("premium");
  });

  it("refuses single-replica, which IPAX retired, and names the key that set it", () => {
    withConfig({ "grid-oib:storageClass": "single-replica" });
    expect(() => storageClass(cfg(), "storageClass")).toThrow(/grid-oib:storageClass is "single-replica".*premium/);
  });

  it("checks the key's own value before its fallback", () => {
    withConfig({ "grid-oib:storageClass": "premium", "grid-oib:ciRunnersScratchStorageClass": "single-replica" });
    expect(() => storageClass(cfg(), "ciRunnersScratchStorageClass", "storageClass")).toThrow(/ciRunnersScratchStorageClass/);
  });

  it("falls back to the stack's class and blames that key", () => {
    withConfig({ "grid-oib:storageClass": "single-replica" });
    expect(() => storageClass(cfg(), "ciRunnersScratchStorageClass", "storageClass")).toThrow(/grid-oib:storageClass is/);
    withConfig({ "grid-oib:storageClass": "standard" });
    expect(storageClass(cfg(), "ciRunnersScratchStorageClass", "storageClass")).toBe("standard");
  });
});

import { describe, it, expect, beforeAll } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig, forProject } from "./src/test-support/stack-config";
import { DependencyGraph } from "./src/test-support/dependency-graph";

const JOB = "kubernetes:batch/v1:Job";
const CRONJOB = "kubernetes:batch/v1:CronJob";
const DEPLOYMENT = "kubernetes:apps/v1:Deployment";

type Container = { image: string; command: string[]; env?: Array<{ name: string; value?: string }> };
type JobInputs = {
  metadata: { annotations?: Record<string, string> };
  spec: {
    backoffLimit: number;
    template: { metadata?: { annotations?: Record<string, string> }; spec: { containers: Container[] } };
  };
};

const RESOURCES: Array<{ type: string; name: string; inputs: Record<string, unknown> }> = [];
let graph: DependencyGraph;

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      RESOURCES.push({ type: args.type, name: args.name, inputs: args.inputs });
      return { id: `${args.name}-id`, state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } } };
    },
    call: () => ({}),
  },
  "workspace",
  "test",
  false,
);

const job = (name: string): JobInputs => {
  const hit = RESOURCES.find((r) => r.type === JOB && r.name === name);
  expect(hit, `${JOB} ${name}`).toBeDefined();
  return hit!.inputs as unknown as JobInputs;
};

describe("deploy Jobs after the rollout", () => {
  beforeAll(async () => {
    graph = new DependencyGraph();
    pulumi.runtime.setAllConfig(forProject({ ...baseStackConfig(), "workspace:observabilityEnabled": "false" }, "workspace"));
    const stack = (await import("./index")) as Record<string, unknown>;
    await Promise.all(
      Object.values(stack)
        .filter((v): v is pulumi.Output<unknown> => pulumi.Output.isInstance(v))
        .map((output) => new Promise((resolve) => output.apply(resolve))),
    );
  }, 120_000);

  describe("the base-corpus sync after the rollout", () => {
    it("is the CronJob's Job, not awaited by the deploy", () => {
      const sync = job("housekeeping-base-corpus-deploy");
      expect(sync.metadata.annotations?.["pulumi.com/skipAwait"]).toBe("true");
      const cron = RESOURCES.find((r) => r.type === CRONJOB && r.name === "housekeeping-base-corpus");
      const cronContainer = (cron?.inputs as { spec: { jobTemplate: { spec: JobInputs["spec"] } } }).spec.jobTemplate
        .spec.template.spec.containers[0];
      const container = sync.spec.template.spec.containers[0];
      expect(container.image).toBe(cronContainer.image);
      expect(container.env).toEqual(cronContainer.env);
    });

    it("runs again whenever the backend image moves", () => {
      expect(job("housekeeping-base-corpus-deploy").spec.template.metadata?.annotations?.["deploy/backend-image"]).toMatch(
        /backend/,
      );
    });

    it("waits for the api tier, which serves the housekeeping route", () => {
      expect(graph.waitsOn(JOB, "housekeeping-base-corpus-deploy", DEPLOYMENT, "api")).toBe(true);
    });
  });
});

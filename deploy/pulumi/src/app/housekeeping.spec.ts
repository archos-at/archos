import { describe, it, expect, beforeAll } from "vitest";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { cronJobSpec } from "../test-support/k8s-shapes";
import { baseStackConfig } from "../test-support/stack-config";

const CRONJOB = "kubernetes:batch/v1:CronJob";
const RESOURCES: Array<{ type: string; name: string; inputs: Record<string, unknown> }> = [];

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

const CONTRACT: { prefix: string; routes: string[] } = JSON.parse(
  readFileSync(join(__dirname, "../../../../contracts/housekeeping-routes.json"), "utf8"),
);
const API_HOUSEKEEPING = `http://api:8000${CONTRACT.prefix}`;

function resolve<T>(value: pulumi.Input<T>): Promise<T> {
  return new Promise((done) => pulumi.output(value).apply((v) => done(v as T)));
}

type Sweep = { name: string; url: string; command: string[] };
let sweeps: Sweep[] = [];

describe("the backend housekeeping CronJobs", () => {
  beforeAll(async () => {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), "grid-oib:observabilityEnabled": "false" });
    const { loadConfig } = await import("../config");
    const { buildSecrets } = await import("./config");
    const { installWorkers } = await import("./workers");

    const cfg = loadConfig();
    const provider = new k8s.Provider("test", { kubeconfig: "apiVersion: v1" });
    const wiring = {
      cfg,
      namespace: "grid",
      provider,
      redisUrl: pulumi.output("redis://dragonfly:6379"),
      seaweedInternalEndpoint: pulumi.output("http://seaweedfs:8333"),
      seaweedPublicEndpoint: pulumi.output("https://s3.example.test"),
      qdrantUrl: pulumi.output("http://qdrant.grid.svc.cluster.local:6333"),
      dsn: () => pulumi.output("postgresql://x"),
      imagePullSecrets: [],
    };
    const secrets = buildSecrets(wiring as never);
    const workers = installWorkers(wiring as never, cfg, secrets, []);
    await Promise.all(workers.housekeeping.map((job) => new Promise((done) => job.id.apply(done))));

    for (const r of RESOURCES.filter((r) => r.type === CRONJOB && r.name.startsWith("housekeeping-"))) {
      const spec = cronJobSpec(await resolve<unknown>(r.inputs.spec));
      const container = spec.jobTemplate.spec.template.spec.containers[0];
      const url = (container?.env ?? []).find((e) => e.name === "SWEEP_URL")?.value ?? "";
      sweeps.push({ name: r.name, url, command: (container as unknown as { command: string[] }).command });
    }
  }, 120_000);

  it("run one CronJob for each housekeeping route of contracts/housekeeping-routes.json", () => {
    expect(sweeps).toHaveLength(CONTRACT.routes.length);
    expect(sweeps.map((s) => s.url.slice(API_HOUSEKEEPING.length)).sort()).toEqual([...CONTRACT.routes].sort());
  });

  it("call each route on the api role", () => {
    for (const sweep of sweeps) expect(sweep.url, sweep.name).toMatch(/^http:\/\/api:8000\/v1\/maintenance\/housekeeping\/[a-z-]+$/);
  });

  it("waits as long as its own budget says, which fetch does not: it gives up on the headers after 300 s", async () => {
    const server = createServer((_request, response) => response.end('{"reaped":1}'));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const [, , script] = sweeps[0].command;
    const fetchGivesUp = "data:text/javascript,globalThis.fetch=()=>Promise.reject(new TypeError('fetch failed'))";
    try {
      const { stdout } = await promisify(execFile)(process.execPath, ["--import", fetchGivesUp, "-e", script], {
        env: { SWEEP_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, INTERNAL_API_TOKEN: "t" },
      });
      expect(stdout).toContain('{"reaped":1}');
    } finally {
      server.close();
    }
  });
});

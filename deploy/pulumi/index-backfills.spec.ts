import { describe, it, expect, beforeAll, vi } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig, forProject } from "./src/test-support/stack-config";
import { DependencyGraph } from "./src/test-support/dependency-graph";
import { BACKEND_BACKFILL_ENV, BACKFILL_SESSION, QDRANT_SEQUENCE, loadBackfills } from "./src/app/backfills";
import { migrationsDigest } from "./src/app/migrations-job";
import { QDRANT_CALLERS } from "./src/platform/network-policies";
import { BACKFILL_POD } from "./src/constants";

const JOB = "kubernetes:batch/v1:Job";
const DEPLOYMENT = "kubernetes:apps/v1:Deployment";
const STATEFULSET = "kubernetes:apps/v1:StatefulSet";
const SERVICE = "kubernetes:core/v1:Service";
const CONFIGMAP = "kubernetes:core/v1:ConfigMap";
const BEFORE = "app-backfill-before";
const AFTER = "app-backfill-after";
const MIGRATE = `app-migrate-${migrationsDigest()}`;
const PHASE_JOBS = ([[BEFORE, "before-readers"], [AFTER, "after-switch"]] as const).filter(([, phase]) =>
  loadBackfills().some((b) => b.phase === phase),
);
const BEFORE_REGISTERED = PHASE_JOBS.some(([name]) => name === BEFORE);

type Env = { name: string; value?: string; valueFrom?: unknown };
type Container = { name: string; image: string; command: string[]; env?: Env[] };
type PodSpec = { containers: Container[]; initContainers?: Container[]; restartPolicy?: string };
type Recorded = { type: string; name: string; inputs: Record<string, unknown> };

const RESOURCES: Recorded[] = [];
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

const podOf = (r: Recorded): PodSpec =>
  (r.inputs as { spec: { template: { spec: PodSpec } } }).spec.template.spec;
const job = (name: string) => {
  const hit = RESOURCES.find((r) => r.type === JOB && r.name === name);
  expect(hit, `${JOB} ${name}`).toBeDefined();
  return hit!;
};
const workloads = () => RESOURCES.filter((r) => r.type === DEPLOYMENT || r.type === STATEFULSET);
const containersOf = (r: Recorded) => [...(podOf(r).initContainers ?? []), ...podOf(r).containers];
const readsStoredData = (r: Recorded) =>
  containersOf(r).some((c) =>
    (c.env ?? []).some((e) => /DATABASE_URL$/.test(e.name) || e.name === "QDRANT_URL"),
  );
const runsAppImage = (r: Recorded) =>
  containersOf(r).some((c) => /(-(backend|frontend|web)|\/files):/.test(c.image));

describe("the backfill Jobs around the rollout", () => {
  beforeAll(async () => {
    graph = new DependencyGraph();
    pulumi.runtime.setAllConfig(forProject({ ...baseStackConfig(), "workspace:observabilityEnabled": "false" }, "workspace"));
    const stack = (await import("./index")) as Record<string, unknown>;
    await Promise.all(
      Object.values(stack)
        .filter((v): v is pulumi.Output<unknown> => pulumi.Output.isInstance(v))
        .map((output) => new Promise((resolve) => output.apply(resolve))),
    );
    await vi.waitFor(() => job(AFTER), { timeout: 30_000 });
  }, 120_000);

  it.skipIf(BEFORE_REGISTERED)("creates no before-readers Job while no backfill of that phase is registered", () => {
    expect(RESOURCES.find((r) => r.type === JOB && r.name === BEFORE)).toBeUndefined();
    expect(RESOURCES.find((r) => r.name.startsWith(`${BEFORE}-scripts`))).toBeUndefined();
  });

  it.runIf(BEFORE_REGISTERED)("runs the before-readers backfills after the migrations and before every workload that reads stored data", () => {
    expect(graph.waitsOn(JOB, BEFORE, JOB, MIGRATE)).toBe(true);
    expect(graph.waitsOn(JOB, BEFORE, SERVICE, "qdrant")).toBe(true);
    const readers = workloads().filter(readsStoredData);
    expect(readers.length).toBeGreaterThan(5);
    for (const r of readers) {
      expect(graph.waitsOn(r.type, r.name, JOB, BEFORE), `${r.name} waits for ${BEFORE}`).toBe(true);
    }
  });

  it("runs the after-switch backfills only once every app workload has rolled out", () => {
    const app = workloads().filter(runsAppImage);
    expect(app.map((r) => r.name)).toEqual(expect.arrayContaining(["frontend", "api", "chat", "purger", "bff-jobs", "files"]));
    for (const r of app) {
      expect(graph.waitsOn(JOB, AFTER, r.type, r.name), `${AFTER} waits for ${r.name}`).toBe(true);
    }
    expect(graph.waitsOn(JOB, AFTER, JOB, MIGRATE)).toBe(true);
    expect(graph.waitsOn(JOB, AFTER, SERVICE, "files"), `${AFTER} waits until the file service answers`).toBe(true);
  });

  it("gives each registered backfill one container in its phase's Job, in name order", () => {
    expect(PHASE_JOBS.map(([name]) => name)).toContain(AFTER);
    for (const [name, phase] of PHASE_JOBS) {
      const registered = loadBackfills().filter((b) => b.phase === phase).map((b) => b.name);
      expect(podOf(job(name)).initContainers?.map((c) => c.name)).toEqual(registered);
    }
  });

  it("runs app-database SQL as the database owner the migrate Job uses, never the runtime role", () => {
    const sql = loadBackfills().filter((b) => b.kind === "sql" && b.database === "app");
    expect(sql.length).toBeGreaterThan(0);
    const migrateEnv = podOf(job(MIGRATE)).containers[0].env ?? [];
    for (const b of sql) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      const urls = (container.env ?? []).filter((e) => /DATABASE_URL$/.test(e.name));
      expect(urls).toEqual(migrateEnv.filter((e) => /DATABASE_URL$/.test(e.name)));
      expect(container.env?.find((e) => e.name === "PGOPTIONS")?.value).toBe(BACKFILL_SESSION);
      expect(container.command.slice(0, 4)).toEqual(["sh", "/backfills/run-sql.sh", b.name, b.phase]);
    }
  });

  it("runs jobs-database SQL as the backend's own direct connection, which owns its tables", () => {
    const jobs = loadBackfills().filter((b) => b.kind === "sql" && b.database === "jobs");
    expect(jobs.map((b) => b.name)).toContain("agent-document-namespace-metadata");
    for (const b of jobs) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      const urls = (container.env ?? []).filter((e) => /DATABASE_URL$/.test(e.name));
      expect(urls).toEqual([
        { name: "APP_MIGRATION_DATABASE_URL", valueFrom: { secretKeyRef: expect.objectContaining({ key: "LISTEN_DB_URL" }) } },
      ]);
      expect(container.env?.find((e) => e.name === "PGOPTIONS")?.value).toBe(BACKFILL_SESSION);
    }
  });

  it("runs files-database SQL as that database's owner", () => {
    const files = loadBackfills().filter((b) => b.kind === "sql" && b.database === "files");
    expect(files.map((b) => b.name)).toContain("files-chat-homes");
    for (const b of files) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      const urls = (container.env ?? []).filter((e) => /DATABASE_URL$/.test(e.name));
      expect(urls).toEqual([
        { name: "APP_MIGRATION_DATABASE_URL", valueFrom: { secretKeyRef: expect.objectContaining({ key: "FILES_MIGRATION_DATABASE_URL" }) } },
      ]);
    }
  });

  it("runs a Qdrant backfill in the backend image: dry run, apply, check", () => {
    for (const b of loadBackfills().filter((x) => x.kind === "qdrant")) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      expect(container.image).toMatch(/-backend:/);
      expect(container.command).toEqual(["sh", "-c", QDRANT_SEQUENCE, b.name, ...b.command]);
      expect(container.env?.map((e) => e.name)).toEqual(expect.arrayContaining(["QDRANT_URL", "QDRANT_API_KEY"]));
    }
    expect(QDRANT_CALLERS).toContain(BACKFILL_POD);
  });

  it("runs a backend backfill in the backend image with the backend's own Qdrant, metadata database and BFF credentials", () => {
    const backend = loadBackfills().filter((x) => x.kind === "backend");
    expect(backend.map((b) => b.name)).toEqual(
      expect.arrayContaining(["document-metadata-document-id", "qdrant-document-id-stamp"]),
    );
    const api = workloads().find((r) => r.type === DEPLOYMENT && r.name === "api")!;
    const apiEnv = new Map(containersOf(api).flatMap((c) => c.env ?? []).map((e) => [e.name, e]));
    for (const b of backend) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      expect(container.image).toMatch(/-backend:/);
      expect(container.command).toEqual(["sh", "-c", QDRANT_SEQUENCE, b.name, ...b.command]);
      const names = (container.env ?? []).map((e) => e.name);
      expect(names).toEqual(expect.arrayContaining(["QDRANT_URL", "QDRANT_API_KEY", "SUMMARY_DB", "FRONTEND_INTERNAL_URL", "INTERNAL_API_TOKEN", "FILES_ACTOR"]));
      expect(names.every((name) => (BACKEND_BACKFILL_ENV as readonly string[]).includes(name))).toBe(true);
      for (const e of container.env ?? []) {
        if (e.name === "FILES_ACTOR") expect(e.value, "a backfill asks the BFF for a maintenance token, which may adopt").toBe("maintenance");
        else expect(e, e.name).toEqual(apiEnv.get(e.name));
      }
    }
  });

  it("runs a workspace backfill in the web image with the settings of the jobs pool", () => {
    const pool = podOf(workloads().find((r) => r.type === DEPLOYMENT && r.name === "bff-jobs")!).containers[0];
    for (const b of loadBackfills().filter((x) => x.kind === "workspace")) {
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      expect(container.image).toBe(pool.image);
      expect(container.env).toEqual(pool.env);
      expect(container.command).toEqual(b.command);
      expect(existsSync(resolve(__dirname, "../../apps/workspace", b.command[1])), b.command[1]).toBe(true);
    }
  });

  it("counts through a read of its own database that cannot hold up the deploy", () => {
    const key = { app: undefined, jobs: "LISTEN_DB_URL", checkpoints: "CHECKPOINT_DB", files: "FILES_MIGRATION_DATABASE_URL" } as const;
    for (const b of loadBackfills()) {
      if (b.kind !== "count") continue;
      const container = podOf(job(b.phase === "after-switch" ? AFTER : BEFORE)).initContainers!.find((c) => c.name === b.name)!;
      expect(container.command).toEqual(["sh", "/backfills/run-count.sh", b.name, b.phase, `/backfills/${b.name}.count.sql`]);
      const [url] = (container.env ?? []).filter((e) => e.name === "APP_MIGRATION_DATABASE_URL");
      expect(url.valueFrom).toMatchObject({ secretKeyRef: { key: key[b.database] ?? "APP_MIGRATION_DATABASE_URL" } });
      expect(container.env?.some((e) => e.name === "PGOPTIONS"), "PgBouncer refuses startup options").toBe(b.database !== "checkpoints");
    }
  });

  it("fails the deploy on a failed backfill and runs again whenever the backend or frontend image moves", () => {
    for (const [name] of PHASE_JOBS) {
      const inputs = job(name).inputs as {
        metadata: { annotations?: Record<string, string> };
        spec: { backoffLimit: number; template: { metadata: { annotations: Record<string, string> } } };
      };
      expect(inputs.metadata.annotations?.["pulumi.com/skipAwait"]).toBeUndefined();
      expect(inputs.spec.backoffLimit).toBeLessThanOrEqual(1);
      expect(podOf(job(name)).restartPolicy).toBe("Never");
      const images = inputs.spec.template.metadata.annotations["deploy/app-images"];
      expect(images).toMatch(/-backend[:@].* .*-frontend[:@]/);
    }
  });

  it("mounts every SQL file the phase runs", () => {
    const maps = RESOURCES.filter((r) => r.type === CONFIGMAP && r.name.startsWith("app-backfill-after"));
    expect(maps).toHaveLength(1);
    const data = (maps[0].inputs as { data: Record<string, string> }).data;
    for (const b of loadBackfills().filter((x) => x.kind === "sql" && x.phase === "after-switch")) {
      expect(Object.keys(data)).toEqual(expect.arrayContaining([`${b.name}.dry-run.sql`, `${b.name}.apply.sql`]));
    }
    expect(data["run-sql.sh"]).toContain('"event\\":\\"backfill.');
  });
});

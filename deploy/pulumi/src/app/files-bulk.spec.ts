import { describe, it, expect, beforeAll } from "vitest";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "../test-support/stack-config";
import { CLUSTER_NAME } from "../data/postgres";
import { SECRET_NAME } from "./config";
import { FILES_BACKLOG_COLUMNS, FILES_BULK_BACKLOG_QUERY, filesScalerGrantsSql } from "./files-bulk";

type Resource = { type: string; name: string; inputs: Record<string, any> };
const RESOURCES: Resource[] = [];

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      RESOURCES.push({ type: args.type, name: args.name, inputs: args.inputs });
      return {
        id: `${args.name}-id`,
        state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } },
      };
    },
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

function find(type: string, name: string): Resource {
  const hit = RESOURCES.find((r) => r.type === type && r.name === name);
  if (!hit) throw new Error(`no ${type} named "${name}"`);
  return hit;
}

function resolve<T>(value: pulumi.Input<T>): Promise<T> {
  return new Promise((done) => pulumi.output(value).apply((v) => done(v as T)));
}

const DEPLOYMENT = "kubernetes:apps/v1:Deployment";
const SCALED = "kubernetes:keda.sh/v1alpha1:ScaledObject";
const AUTH = "kubernetes:keda.sh/v1alpha1:TriggerAuthentication";
const SECRET = "kubernetes:core/v1:Secret"; // pragma: allowlist secret (a Pulumi resource type)
const JOB = "kubernetes:batch/v1:Job";
const PDB = "kubernetes:policy/v1:PodDisruptionBudget";
const NETPOL = "kubernetes:networking.k8s.io/v1:NetworkPolicy";
const SECRET_SIGNATURE = "4dabf18193072939515e22adb298388d"; // pragma: allowlist secret (Pulumi's public secret marker)

const STACK = {
  "grid-oib:nodeGroupApp": "Node",
  "grid-oib:nodeGroupBatch": "batch",
  "grid-oib:filesBulkMaxReplicas": "6",
  "grid-oib:filesAtOnce": "8",
};

type EnvVar = { name: string; value?: string; valueFrom?: { secretKeyRef: { name: string; key: string } } };
type PodSpec = { nodeSelector?: Record<string, string>; containers: Array<{ env: EnvVar[] }> };

async function pod(deployment: string): Promise<{ spec: PodSpec; env: Record<string, string | undefined> }> {
  const spec = await resolve(find(DEPLOYMENT, deployment).inputs.spec as Record<string, any>);
  const podSpec = spec.template.spec as PodSpec;
  const env = Object.fromEntries((await resolve(podSpec.containers[0].env)).map((e) => [e.name, e.value]));
  return { spec: podSpec, env };
}

async function policies(): Promise<Array<{ name: string; spec: Record<string, any> }>> {
  return Promise.all(
    RESOURCES.filter((r) => r.type === NETPOL).map(async (r) => ({ name: r.name, spec: await resolve(r.inputs.spec as Record<string, any>) })),
  );
}

const names = (peers: Array<{ podSelector?: { matchLabels?: Record<string, string> } }>) =>
  peers.map((peer) => peer.podSelector?.matchLabels?.["app.kubernetes.io/name"]).filter(Boolean);

let cfg: Awaited<ReturnType<typeof import("../config")["loadConfig"]>>;

describe("the file service's bulk pool", () => {
  beforeAll(async () => {
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...STACK });
    const { loadConfig } = await import("../config");
    const { installFiles } = await import("./files");
    const { installFilesBulkPool } = await import("./files-bulk");
    const { installNetworkPolicies } = await import("../platform/network-policies");
    cfg = loadConfig();
    const provider = new k8s.Provider("test", { kubeconfig: "apiVersion: v1" });
    const wiring = {
      cfg,
      namespace: "app",
      provider,
      redisUrl: pulumi.output("redis://dragonfly:6379"),
      seaweedInternalEndpoint: pulumi.output("http://seaweedfs:8333"),
      seaweedPublicEndpoint: pulumi.output("https://s3.example.test"),
      qdrantUrl: pulumi.output("http://qdrant.app.svc.cluster.local:6333"),
      dsn: (opts: { db: string; as?: { user: string } }) =>
        pulumi.output(`postgresql://${opts.as?.user ?? "owner"}:pw@pg-rw.app.svc.cluster.local:5432/${opts.db}?sslmode=require`),
      imagePullSecrets: [{ name: "pull" }],
      gotenbergUrl: pulumi.output("http://gotenberg:3000"),
    };
    const secret = new k8s.core.v1.Secret("app", { metadata: { name: SECRET_NAME } }, { provider });
    const secrets = { secret, checksum: pulumi.output("abc") };
    const files = installFiles(wiring as never, cfg, secrets, []);
    const pool = installFilesBulkPool(wiring as never, cfg, secrets, files, []);
    installNetworkPolicies(cfg, provider, "app");
    for (const r of [files.deployment, pool.deployment, pool.scaledObject, pool.pdb, pool.grants]) {
      await new Promise((done) => r.id.apply(done));
    }
  }, 60_000);

  describe("where it reads", () => {
    it("runs on the batch nodes and claims only bulk reads, while the interactive pods on the app nodes claim the rest", async () => {
      const bulk = await pod("files-bulk");
      const interactive = await pod("files");

      expect(bulk.spec.nodeSelector).toEqual({ "k8s.at/node-group": "batch" });
      expect(bulk.env.FILES_CLAIMS).toBe("bulk");
      expect(interactive.spec.nodeSelector).toEqual({ "k8s.at/node-group": "Node" });
      expect(interactive.env.FILES_CLAIMS).toBe("interactive");
    });

    it("is the interactive pod's image and settings, but tells no listener and converts one document at a time on a pool sized for it", async () => {
      const bulk = await pod("files-bulk");
      const interactive = await pod("files");
      const { FILES_BULK_CONVERTING_AT_ONCE, filesDbConnections } = await import("../config/files");
      const differs = ["FILES_CLAIMS", "FILES_CONVERTING_AT_ONCE", "FILES_DB_CONNECTIONS", "FILES_CHANGES_URL", "FILES_AGENT_CHANGES_URL"];
      const same = (env: Record<string, string | undefined>) => Object.entries(env).filter(([name]) => !differs.includes(name));

      expect(same(bulk.env)).toEqual(same(interactive.env));
      expect(bulk.env).not.toHaveProperty("FILES_CHANGES_URL");
      expect(bulk.env).not.toHaveProperty("FILES_AGENT_CHANGES_URL");
      expect(interactive.env.FILES_CHANGES_URL).toBeDefined();
      expect(interactive.env.FILES_AGENT_CHANGES_URL).toBeDefined();
      expect(bulk.env.FILES_CONVERTING_AT_ONCE).toBe(String(FILES_BULK_CONVERTING_AT_ONCE));
      expect(bulk.env.FILES_DB_CONNECTIONS).toBe(String(filesDbConnections(FILES_BULK_CONVERTING_AT_ONCE)));
      const images = [bulk.spec, interactive.spec].map((s) => (s.containers[0] as unknown as { image: string }).image);
      expect(images[0]).toBe(images[1]);
    });

    it("loses at most one pod at a time to a node drain", async () => {
      const spec = await resolve(find(PDB, "files-bulk").inputs.spec as Record<string, any>);
      expect(spec.maxUnavailable).toBe(1);
      expect(spec.selector.matchLabels["app.kubernetes.io/name"]).toBe("files-bulk");
    });
  });

  describe("how far it scales", () => {
    it("starts at zero and leaves its count to KEDA, which grows it on the bulk backlog up to filesBulkMaxReplicas, one pod per FILES_AT_ONCE reads", async () => {
      const deployment = await resolve(find(DEPLOYMENT, "files-bulk").inputs.spec as Record<string, any>);
      const spec = await resolve(find(SCALED, "files-bulk").inputs.spec as Record<string, any>);

      expect(deployment.replicas).toBe(0);
      expect(spec.scaleTargetRef).toEqual({ name: "files-bulk" });
      expect(spec.minReplicaCount).toBe(0);
      expect(spec.maxReplicaCount).toBe(6);
      expect(spec.triggers).toEqual([
        {
          type: "postgresql",
          metricType: "AverageValue",
          metadata: { query: FILES_BULK_BACKLOG_QUERY, targetQueryValue: "8", activationTargetQueryValue: "0" },
          authenticationRef: { name: "files-bulk-backlog-auth" },
        },
      ]);
    });

    it("counts the bulk reads that wait or run, never a parked, held, failed, forgotten or finished one", () => {
      expect(FILES_BULK_BACKLOG_QUERY).toBe(
        "SELECT count(*) FROM files.document " +
          "WHERE bulk AND NOT gone AND failed IS NULL AND held IS NULL AND done < asked " +
          "AND (due <= now() OR lease_until > now())",
      );
    });

    it("reserves every pod's pool and one surge pod's in the Postgres budget, and a conversion slot per pod in the converter", async () => {
      const { pgConnectionBudget } = await import("../config/pg-connection-budget");
      const { renditionCeiling, gotenbergCapacity } = await import("../config");
      const { FILES_BULK_CONVERTING_AT_ONCE, FILES_CONVERTING_AT_ONCE, filesDbConnections } = await import("../config/files");
      const budget = pgConnectionBudget(cfg);

      expect(budget.reserve.find((part) => /bulk pool/.test(part.name))?.connections).toBe((6 + 1) * filesDbConnections(FILES_BULK_CONVERTING_AT_ONCE));
      expect(renditionCeiling(cfg)).toBe(cfg.files.replicas * FILES_CONVERTING_AT_ONCE + 6 * FILES_BULK_CONVERTING_AT_ONCE);
      expect(renditionCeiling(cfg)).toBeLessThanOrEqual(gotenbergCapacity(cfg));
    });

    it("is off, and the interactive pods claim every read, until a stack gives it a ceiling", async () => {
      const { loadFiles, filesBulkPool, filesBulkPgConnections } = await import("../config/files");
      const images = { registry: "r", tag: "t", commits: {} };
      const config = (values: Record<string, string>) =>
        ({ get: (k: string) => values[k], getNumber: (k: string) => (values[k] === undefined ? undefined : Number(values[k])) }) as never;

      const off = loadFiles(config({}), images);
      expect(off.bulkMaxReplicas).toBe(0);
      expect(filesBulkPool(off)).toBe(false);
      expect(filesBulkPgConnections(off)).toBe(0);
      expect(() => loadFiles(config({ filesBulkMaxReplicas: "-1" }), images)).toThrow(/whole number of at least 0/);
      expect(() => loadFiles(config({ filesBulkMaxReplicas: "1.5" }), images)).toThrow(/whole number of at least 0/);
    });
  });

  describe("the backlog the scaler reads", () => {
    it("is read as the read-only scaler login on the file service's database, from a Secret no pod reads", async () => {
      const raw = await resolve(find(SECRET, "files-keda-scaler").inputs.stringData as Record<string, any>);
      const data = raw[SECRET_SIGNATURE] ? raw.value : raw;
      expect(Object.keys(data)).toEqual(["KEDA_FILES_DB_URL"]);
      expect(data.KEDA_FILES_DB_URL).toMatch(/^postgresql:\/\/keda_scaler:[^@]+@[^/]+\/files\?sslmode=require$/);
      const auth = await resolve(find(AUTH, "files-bulk-backlog-auth").inputs.spec as Record<string, any>);
      expect(auth.secretTargetRef).toEqual([{ parameter: "connection", name: "files-keda-scaler", key: "KEDA_FILES_DB_URL" }]);
    });

    it("is granted the columns the count reads and no other right", () => {
      const sql = filesScalerGrantsSql();
      expect(sql).toBe(
        [
          "GRANT USAGE ON SCHEMA files TO keda_scaler;",
          "REVOKE ALL ON ALL TABLES IN SCHEMA files FROM keda_scaler;",
          "GRANT SELECT (bulk, gone, failed, held, done, asked, due, lease_until) ON files.document TO keda_scaler;",
          "",
        ].join("\n"),
      );
      expect(sql).not.toMatch(/\bGRANT (INSERT|UPDATE|DELETE|TRUNCATE|ALL)\b|GRANT SELECT ON/i);
      const where = FILES_BULK_BACKLOG_QUERY.replace("SELECT count(*) FROM files.document WHERE ", "");
      const read = new Set(where.match(/[a-z_]+/g)!.filter((word) => !["and", "not", "or", "is", "null", "now"].includes(word.toLowerCase())));
      expect([...read].sort()).toEqual([...FILES_BACKLOG_COLUMNS].sort());
    });

    it("is granted by the schema's owner after each migration, before the scaler first counts", async () => {
      const job = RESOURCES.find((r) => r.type === JOB && r.name.startsWith("files-scaler-grants-"));
      expect(job).toBeDefined();
      const container = (await resolve(job!.inputs.spec as Record<string, any>)).template.spec.containers[0];
      expect(container.env).toEqual([
        { name: "FILES_MIGRATION_DATABASE_URL", valueFrom: { secretKeyRef: { name: SECRET_NAME, key: "FILES_MIGRATION_DATABASE_URL" } } },
      ]);
      expect(container.args[0]).toContain(filesScalerGrantsSql());
      expect(container.args[0]).toContain("ON_ERROR_STOP=1");

      const { filesMigrateJobName } = await import("./files");
      const { filesScalerGrantsJobName } = await import("./files-bulk");
      expect(job!.name).toBe(filesScalerGrantsJobName());
      expect(filesScalerGrantsJobName()).not.toBe(filesMigrateJobName());
    });
  });

  describe("the network", () => {
    it("lets the pool reach every peer the interactive pods reach, by the same egress", async () => {
      const all = await policies();
      const egress = all.find((p) => p.name === "files-egress")!.spec;
      expect(egress.podSelector).toEqual({
        matchExpressions: [{ key: "app.kubernetes.io/name", operator: "In", values: ["files", "files-bulk"] }],
      });
      for (const { name, spec } of all) {
        for (const rule of spec.ingress ?? []) {
          const from = names(rule.from ?? []);
          if (from.includes("files")) expect(from, name).toContain("files-bulk");
        }
      }
      const { QDRANT_CALLERS } = await import("../platform/network-policies");
      expect(QDRANT_CALLERS).toContain("files-bulk");
    });

    it("admits only the metrics agent to the pool, which serves no caller", async () => {
      const all = await policies();
      const intra = all.find((p) => p.name === "allow-same-namespace")!.spec;
      expect(intra.podSelector.matchExpressions[0].values).toContain("files-bulk");
      const toPool = all.filter(({ spec }) => spec.podSelector?.matchLabels?.["app.kubernetes.io/name"] === "files-bulk");
      expect(toPool.map((p) => p.name)).toEqual(["files-bulk-scrape-only"]);
      expect(toPool[0].spec.ingress).toEqual([
        { from: [{ podSelector: { matchLabels: { "app.kubernetes.io/name": "otel-agent" } } }], ports: [{ protocol: "TCP", port: 8700 }] },
      ]);
    });

    it("lets KEDA's operator reach the app cluster's Postgres on 5432 alone, to count the backlog", async () => {
      const spec = (await policies()).find((p) => p.name === "allow-keda-to-postgres")!.spec;
      expect(spec.podSelector).toEqual({ matchLabels: { "cnpg.io/cluster": CLUSTER_NAME } });
      expect(spec.ingress).toEqual([
        {
          from: [
            {
              namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "keda" } },
              podSelector: { matchLabels: { "app.kubernetes.io/name": "keda-operator" } },
            },
          ],
          ports: [{ protocol: "TCP", port: 5432 }],
        },
      ]);
    });
  });
});

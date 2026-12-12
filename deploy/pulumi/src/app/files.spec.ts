import { describe, it, expect, beforeAll } from "vitest";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { readFileSync, readdirSync } from "node:fs";
import { load } from "js-yaml";
import { join } from "node:path";
import { FILES_AGENT_CHANGES_PATH, FILES_CHANGES_PATH } from "./files";
import { baseStackConfig } from "../test-support/stack-config";

const RESOURCES: Array<{ type: string; name: string; inputs: Record<string, any> }> = [];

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

function find(type: string, name: string) {
  const hit = RESOURCES.find((r) => r.type === type && r.name === name);
  if (!hit) throw new Error(`no ${type} named "${name}"`);
  return hit;
}

function resolve<T>(value: pulumi.Input<T>): Promise<T> {
  return new Promise((done) => pulumi.output(value).apply((v) => done(v as T)));
}

const NETPOL = "kubernetes:networking.k8s.io/v1:NetworkPolicy";
const DEPLOYMENT = "kubernetes:apps/v1:Deployment";
const SERVICE = "kubernetes:core/v1:Service";
const CONFIG_MAP = "kubernetes:core/v1:ConfigMap";
const JOB = "kubernetes:batch/v1:Job";
const ROUTE = "kubernetes:gateway.networking.k8s.io/v1:HTTPRoute";
type EnvVar = { name: string; value?: string; valueFrom?: { secretKeyRef: { name: string; key: string } } };

describe("files", () => {
  let env: EnvVar[] = [];
  let callerEnv: Record<string, EnvVar[]> = {};
  let secretName = "";

  beforeAll(async () => {
    pulumi.runtime.setAllConfig({
      ...baseStackConfig(),
      "grid-oib:observabilityEnabled": "false",
    });
    const { loadConfig } = await import("../config");
    const { installFiles } = await import("./files");
    const { installNetworkPolicies } = await import("../platform/network-policies");
    const { SECRET_NAME, chatEnv, apiEnv, workerEnv, folderCardsWorkerEnv, frontendEnv, purgerEnv } = await import("./config");
    const { bffJobsEnv } = await import("./bff-jobs-env");
    secretName = SECRET_NAME;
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
      imagePullSecrets: [{ name: "pull" }],
      gotenbergUrl: pulumi.output("http://gotenberg:3000"),
    };
    const secret = new k8s.core.v1.Secret("app", { metadata: { name: SECRET_NAME } }, { provider });
    const files = installFiles(wiring, cfg, { secret, checksum: pulumi.output("abc") }, []);
    callerEnv = {
      chat: chatEnv(wiring) as EnvVar[],
      api: apiEnv(wiring) as EnvVar[],
      "agent-worker": workerEnv(wiring) as EnvVar[],
      "folder-cards-worker": folderCardsWorkerEnv(wiring, "/tmp/alive") as EnvVar[],
      frontend: frontendEnv(wiring) as EnvVar[],
      "bff-jobs": bffJobsEnv(wiring) as EnvVar[],
      purger: purgerEnv(wiring) as EnvVar[],
    };
    installNetworkPolicies(cfg, provider, "grid");
    await new Promise((done) => files.service.id.apply(done));
    await new Promise((done) => files.pdb.id.apply(done));
    await new Promise((done) => files.alerts.id.apply(done));
    await new Promise((done) => files.migrate.id.apply(done));
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);
    env = await resolve(spec.template.spec.containers[0].env);
  });

  it("runs from the registry the app images come from, with a pool that holds every conversion and three more connections", async () => {
    const { loadFiles, filesDbConnections, filesPgConnections } = await import("../config/files");
    const images = { registry: "ghcr.io/archos-at", tag: "sha-abc", commits: {} };
    const config = (values: Record<string, string>) =>
      ({
        get: (k: string) => values[k],
        getNumber: (k: string) => (values[k] === undefined ? undefined : Number(values[k])),
        getBoolean: (k: string) => (values[k] === undefined ? undefined : values[k] === "true"),
      }) as never;

    const files = loadFiles(config({}), images);
    expect(files).toEqual({ image: "ghcr.io/archos-at/files:sha-abc", replicas: 2, atOnce: 8, bulkMaxReplicas: 0 });
    expect(loadFiles(config({ filesImage: "r/x@sha256:1" }), images).image).toBe("r/x@sha256:1");
    expect(filesDbConnections()).toBe(2 + 3);
    expect(filesPgConnections(files)).toBe((2 + 1) * 5);
    expect(env.find((e) => e.name === "FILES_DB_CONNECTIONS")?.value).toBe("5");
    expect(env.find((e) => e.name === "FILES_CLAIMS")?.value).toBe("all");
  });

  it("migrates its schema in a Job as the owning role, which grants the pods' role its rows and nothing more", async () => {
    const { filesMigrateJobName } = await import("./files");
    const job = await resolve(find(JOB, filesMigrateJobName()).inputs.spec);
    const c = job.template.spec.containers[0];

    expect(c.command).toEqual(["/usr/local/bin/files", "migrate"]);
    expect(c.env).toEqual([
      { name: "FILES_DATABASE_URL", valueFrom: { secretKeyRef: { name: secretName, key: "FILES_MIGRATION_DATABASE_URL" } } },
      { name: "FILES_RUNTIME_ROLE", value: "files_rw" },
    ]);
    expect(c.securityContext.readOnlyRootFilesystem).toBe(true);
    expect(env.find((e) => e.name === "FILES_MIGRATES_AT_START")?.value).toBe("false");
    expect(env.find((e) => e.name === "FILES_DATABASE_URL")?.valueFrom?.secretKeyRef.key).toBe("FILES_DATABASE_URL");
  });

  it("names its migration Job by the migrations, so a new one runs only when they change", async () => {
    const { filesMigrateJobName } = await import("./files");
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(join(tmpdir(), "files-migrations-"));
    writeFileSync(join(dir, "first"), "one change");
    const before = filesMigrateJobName(dir);
    expect(filesMigrateJobName(dir)).toBe(before);
    writeFileSync(join(dir, "second"), "another change");
    expect(filesMigrateJobName(dir)).not.toBe(before);
  });

  it("runs as the image's non-root user with a read-only root, no token and no service links", async () => {
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);
    const pod = spec.template.spec;
    const c = pod.containers[0];

    expect(pod.automountServiceAccountToken).toBe(false);
    expect(pod.enableServiceLinks).toBe(false);
    expect(pod.securityContext).toEqual({ runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532 });
    expect(c.securityContext).toEqual({
      allowPrivilegeEscalation: false,
      privileged: false,
      capabilities: { drop: ["ALL"] },
      seccompProfile: { type: "RuntimeDefault" },
      readOnlyRootFilesystem: true,
    });
    expect(pod.imagePullSecrets).toEqual([{ name: "pull" }]);
  });

  it("is restarted only when its process or work loop is stuck, taken out of the Service while its database or store is unreachable, and gets five minutes to migrate its schema before the first probe counts", async () => {
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);
    const c = spec.template.spec.containers[0];
    const svc = await resolve(find(SERVICE, "files").inputs.spec);

    expect(c.ports).toEqual([{ containerPort: 8700, name: "http" }]);
    expect(c.startupProbe.httpGet).toEqual({ path: "/livez", port: 8700 });
    expect(c.livenessProbe.httpGet).toEqual({ path: "/livez", port: 8700 });
    expect(c.readinessProbe.httpGet).toEqual({ path: "/readyz", port: 8700 });
    expect(c.startupProbe.periodSeconds * c.startupProbe.failureThreshold).toBe(300);
    expect(svc.ports).toEqual([{ port: 8700, targetPort: 8700, name: "http" }]);
    expect(svc.type).toBeUndefined();
  });

  it("surges at a rollout and outlives a work lease after SIGTERM", async () => {
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);
    const pod = spec.template.spec;

    expect(spec.replicas).toBe(2);
    expect(spec.strategy.rollingUpdate.maxUnavailable).toBe(0);
    expect(pod.containers[0].lifecycle.preStop.sleep.seconds).toBe(5);
    expect(pod.terminationGracePeriodSeconds).toBeGreaterThan(5 + 30);
    expect(env.find((e) => e.name === "FILES_LEASE_SECONDS")?.value).toBe("30");
  });

  it("requests its CPU through the stack's scale, so a small stack can shrink it", async () => {
    const { scaledCpuRequest } = await import("../config/cpu-requests");
    const { FILES } = await import("./files");
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);

    expect(spec.template.spec.containers[0].resources).toEqual(scaledCpuRequest(FILES.resources));
    expect(FILES.resources.limits.memory).toBe("2Gi");
    expect(FILES.resources.requests.memory).toBe(FILES.resources.limits.memory);
  });

  it("is scraped for its work gauges on its own port, and ships the rules that alert on a stale queue and failing reads", async () => {
    const spec = await resolve(find(DEPLOYMENT, "files").inputs.spec);
    const annotations = spec.template.metadata.annotations;
    const { FILES_ALERT_RULES, filesAlertRules } = await import("./files-alerts");
    const { objectName } = await import("../names");
    const rules = await resolve(find(CONFIG_MAP, FILES_ALERT_RULES).inputs.data);

    expect(annotations["prometheus.io/scrape"]).toBe("true");
    expect(annotations["prometheus.io/port"]).toBe("8700");
    expect(annotations["prometheus.io/path"]).toBe("/metrics");
    expect(rules["files.rules.yaml"]).toBe(filesAlertRules(objectName("namespace")));
    expect(rules["files.rules.yaml"]).toContain("alert: FilesQueueStale");
    expect(rules["files.rules.yaml"]).toContain('expr: "max(files_queue_oldest_seconds) > 1800"');
    expect(rules["files.rules.yaml"]).toContain("alert: FilesReadsFailing");
  });

  it("takes no file larger than a quarter of its memory, which is also the most file bytes its reads and pictures hold at once", async () => {
    expect(env.find((e) => e.name === "FILES_MAX_BYTES")?.value).toBe(String(512 * 1024 ** 2));
  });

  it("reserves its pool for each replica and one surge replica in the Postgres connection budget", async () => {
    const { pgConnectionBudget } = await import("../config/pg-connection-budget");
    const { loadConfig } = await import("../config");
    const cfg = loadConfig();
    const budget = pgConnectionBudget(cfg);

    expect(budget.reserve.find((part) => /file service/.test(part.name))?.connections).toBe(15);
    expect(budget.total).toBe(budget.pooled + budget.reserveTotal);
  });

  it("gets every setting the service refuses to start without", async () => {
    const names = env.map((e) => e.name);
    for (const required of [
      "FILES_DATABASE_URL",
      "FILES_CALLBACK_TOKEN",
      "FILES_S3_ENDPOINT",
      "FILES_S3_BUCKET",
      "FILES_S3_ACCESS_KEY",
      "FILES_S3_SECRET_KEY",
    ]) {
      expect(names, required).toContain(required);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  it("connects as its own role to its own database, never as the app database's owner", async () => {
    const database = env.find((e) => e.name === "FILES_DATABASE_URL");
    expect(database?.valueFrom?.secretKeyRef).toEqual({ name: secretName, key: "FILES_DATABASE_URL" });
    expect(env.some((e) => e.valueFrom?.secretKeyRef?.key === "APP_MIGRATION_DATABASE_URL")).toBe(false);
  });

  it("knows the web app and the agent each by its own token", async () => {
    const value = (name: string) => env.find((e) => e.name === name);
    expect(value("FILES_WEB_TOKEN")?.valueFrom?.secretKeyRef).toEqual({ name: secretName, key: "FILES_WEB_TOKEN" });
    expect(value("FILES_AGENT_TOKEN")?.valueFrom?.secretKeyRef).toEqual({ name: secretName, key: "FILES_AGENT_TOKEN" });
  });

  it("reads and writes the bucket the web app's documents are in, as the web app's write identity", async () => {
    const value = (name: string) => env.find((e) => e.name === name);
    expect(value("FILES_S3_ENDPOINT")?.value).toBe("http://seaweedfs:8333");
    expect(value("FILES_S3_BUCKET")?.value).toBe("grid-documents");
    expect(value("FILES_S3_SECRET_KEY")?.valueFrom?.secretKeyRef).toEqual({ name: secretName, key: "SEAWEED_SECRET_KEY" });
  });

  it("gets the vector store, cache and embedding settings the Python tiers get, with the ingest tier's provider key", async () => {
    const value = (name: string) => env.find((e) => e.name === name);
    expect(value("QDRANT_URL")?.value).toBe("http://qdrant.grid.svc.cluster.local:6333");
    expect(value("QDRANT_GRPC_URL")?.value).toBe("http://qdrant.grid.svc.cluster.local:6334");
    expect(value("QDRANT_API_KEY")?.valueFrom?.secretKeyRef.key).toBe("QDRANT_API_KEY");
    expect(value("REDIS_URL")?.valueFrom?.secretKeyRef.key).toBe("REDIS_URL");
    expect(value("EMBED_MODEL")?.value).toBeTruthy();
    expect(value("EMBED_BASE_URL")?.value).toBeTruthy();
    expect(value("EMBED_API_KEY")?.valueFrom?.secretKeyRef.key).toBe("OPENROUTER_INGEST_API_KEY");
  });

  it("asks the model the Python tiers read pages with, on the ingest tier's key, and names its stack on every trace", async () => {
    const value = (name: string) => env.find((e) => e.name === name);
    expect(value("VLM_MODEL")?.value).toBeTruthy();
    expect(value("VLM_BASE_URL")?.value).toBeTruthy();
    for (const key of ["OPENROUTER_API_KEY", "VLM_API_KEY"]) {
      expect(value(key)?.valueFrom?.secretKeyRef.key, key).toBe("OPENROUTER_INGEST_API_KEY");
    }
    expect(value("APP_ENV")?.value).toBe("production");
    expect(value("POSTHOG_DEPLOYMENT")?.value).toBe(pulumi.getStack());
    expect(env.filter((e) => e.name.startsWith("LANGFUSE_"))).toEqual([]);
  });

  it("is reachable from the web app's server side, the purger, the agent host, the folder-cards worker and the deploy's backfills alone, on 8700, and has no public route", async () => {
    const pol = await resolve(find(NETPOL, "files-callers-only").inputs.spec);
    expect(pol.podSelector).toEqual({ matchLabels: { "app.kubernetes.io/name": "files" } });
    expect(pol.policyTypes).toEqual(["Ingress"]);
    expect(pol.ingress).toEqual([
      {
        from: ["frontend", "bff-jobs", "purger", "chat", "api", "agent-worker", "folder-cards-worker", "app-backfill"].map((name) => ({
          podSelector: { matchLabels: { "app.kubernetes.io/name": name } },
        })),
        ports: [{ protocol: "TCP", port: 8700 }],
      },
    ]);
    const intra = await resolve(find(NETPOL, "allow-same-namespace").inputs.spec);
    expect(intra.podSelector.matchExpressions[0].values).toContain("files");
    expect(RESOURCES.filter((r) => r.type === ROUTE)).toEqual([]);
  });

  it("admits every tier it hands its address to, so a tier given the address can also reach it", async () => {
    const pol = await resolve(find(NETPOL, "files-callers-only").inputs.spec);
    const admitted = pol.ingress[0].from.map((peer: { podSelector: { matchLabels: Record<string, string> } }) => peer.podSelector.matchLabels["app.kubernetes.io/name"]);
    const addressed = Object.keys(callerEnv).filter((tier) => callerEnv[tier].some((e) => e.name === "FILES_URL"));
    expect(addressed.filter((tier) => !admitted.includes(tier))).toEqual([]);
  });

  it("verifies its callers' tokens by the public key alone, which the tiers that sign them hold the private half of", async () => {
    const { createPublicKey } = await import("node:crypto");
    const x = await resolve(env.find((e) => e.name === "FILES_CALLER_KEY")!.value!);
    expect(createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }).asymmetricKeyType).toBe("ed25519");
    expect(env.some((e) => e.valueFrom?.secretKeyRef?.key === "FILES_SIGNING_KEY")).toBe(false);
    const signs = (tier: string) => callerEnv[tier].some((e) => e.name === "FILES_SIGNING_KEY" && e.valueFrom?.secretKeyRef?.key === "FILES_SIGNING_KEY");
    expect(Object.keys(callerEnv).filter(signs).sort()).toEqual(["bff-jobs", "frontend", "purger"]);
  });

  it("holds no token that asks the BFF for a grant, which the tiers that call it do", async () => {
    expect(env.some((e) => e.valueFrom?.secretKeyRef?.key === "FILES_GRANT_TOKEN")).toBe(false);
    const asks = (tier: string) => callerEnv[tier].some((e) => e.name === "FILES_GRANT_TOKEN" && e.valueFrom?.secretKeyRef?.key === "FILES_GRANT_TOKEN");
    expect(Object.keys(callerEnv).filter((tier) => !asks(tier))).toEqual([]);
  });

  it("calls the BFF and the agent host by its own token, which only those two check, never by the internal token", async () => {
    const value = (name: string) => env.find((e) => e.name === name);
    expect(env.filter((e) => e.name === "INTERNAL_API_TOKEN" || e.valueFrom?.secretKeyRef?.key === "INTERNAL_API_TOKEN")).toEqual([]);
    expect(value("FILES_CALLBACK_TOKEN")?.valueFrom?.secretKeyRef).toEqual({ name: secretName, key: "FILES_CALLBACK_TOKEN" });
    const checks = (tier: string) => callerEnv[tier].some((e) => e.name === "FILES_CALLBACK_TOKEN" && e.valueFrom?.secretKeyRef?.key === "FILES_CALLBACK_TOKEN");
    expect(Object.keys(callerEnv).filter(checks).sort()).toEqual(["api", "frontend"]);
  });

  it("accepts the tokens of a second signing key beside the signing key's while a rotation is staged", async () => {
    const { derivedEd25519Key, ed25519KeyPair } = await import("../config/signing-keys");
    const current = derivedEd25519Key(pulumi.output("pg-secret"), "files-caller");
    const accepted = derivedEd25519Key(pulumi.output("pg-other"), "files-caller");
    const [x, other] = await Promise.all([resolve(ed25519KeyPair(current).publicKey), resolve(ed25519KeyPair(accepted).publicKey)]);
    expect(await resolve(ed25519KeyPair(current).acceptedPublicKeys)).toBe(x);
    expect(await resolve(ed25519KeyPair(current, accepted).acceptedPublicKeys)).toBe(`${x},${other}`);
    expect(await resolve(ed25519KeyPair(current, current).acceptedPublicKeys)).toBe(x);
  });

  it("derives the signing key from the stack's own secret, so a stack without one set still has a pair", async () => {
    const { derivedEd25519Key, ed25519KeyPair } = await import("../config/signing-keys");
    const { createPrivateKey, createPublicKey, sign, verify } = await import("node:crypto");
    const pair = ed25519KeyPair(derivedEd25519Key(pulumi.output("pg-secret"), "files-caller"));
    const [privateKey, x] = await Promise.all([resolve(pair.privateKey), resolve(pair.publicKey)]);
    expect(await resolve(derivedEd25519Key(pulumi.output("pg-secret"), "files-caller"))).toBe(privateKey);
    expect(await resolve(derivedEd25519Key(pulumi.output("pg-other"), "files-caller"))).not.toBe(privateKey);
    const signed = sign(null, Buffer.from("files"), createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" }));
    expect(verify(null, Buffer.from("files"), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }), signed)).toBe(true);
  });

  it("hands its address to every tier that calls it", async () => {
    const address = (tier: string) => callerEnv[tier].find((e) => e.name === "FILES_URL")?.value;
    const svc = await resolve(find(SERVICE, "files").inputs.spec);

    for (const tier of Object.keys(callerEnv)) {
      expect(address(tier), tier).toBe(`http://files:${svc.ports[0].port}`);
    }
  });

  it("books usage with and pulls keys from the web app, converts through Gotenberg and the agent host, and signs links for the browser's address", async () => {
    const value = async (name: string) => resolve(env.find((e) => e.name === name)?.value);
    expect(await value("FRONTEND_INTERNAL_URL")).toBe("http://frontend:3000");
    expect(await value("BACKEND_URL")).toBe("http://api:8000");
    expect(await value("FILES_CHANGES_URL")).toBe("http://frontend:3000/api/internal/files/changed");
    expect(await value("FILES_AGENT_CHANGES_URL")).toBe("http://api:8000/v1/documents/learned");
    expect(await value("GOTENBERG_URL")).toBe("http://gotenberg:3000");
    expect(await value("FILES_S3_PUBLIC_ENDPOINT")).toBe("https://s3.example.test");
    const converter = await resolve(find(NETPOL, "gotenberg-files-only").inputs.spec);
    expect(converter.ingress[0].from).toContainEqual({ podSelector: { matchLabels: { "app.kubernetes.io/name": "files" } } });
  });

  it("may reach the vector store, which admits named callers only", async () => {
    const { QDRANT_CALLERS } = await import("../platform/network-policies");
    expect(QDRANT_CALLERS).toContain("files");
  });

  it("reaches only the destinations its egress table names, each one a row of the data-flow register", async () => {
    const { FILES_EGRESS, IN_CLUSTER, filesEgress } = await import("./files-egress");
    const { loadConfig } = await import("../config");
    const register = join(__dirname, "..", "..", "..", "..", "configs", "subprocessors");
    type Row = { id?: string; status?: string; env?: string[] | Record<string, string> };
    const rows = new Map<string, Row>();
    for (const file of readdirSync(register).filter((name) => name.endsWith(".yaml"))) {
      const row = load(readFileSync(join(register, file), "utf8")) as Row;
      rows.set(row.id ?? file.replace(/\.yaml$/, ""), row);
    }
    const claimed = (id: string, variable: string) => {
      const listed = rows.get(id)?.env ?? [];
      return Array.isArray(listed) ? listed.includes(variable) : variable in listed;
    };
    for (const destination of FILES_EGRESS.filter((d) => d.register.length > 0)) {
      for (const id of destination.register) {
        expect(rows.has(id), `${destination.what}: ${id} is no file of configs/subprocessors`).toBe(true);
        expect(["active", "conditional", undefined], `${destination.what}: ${id} is latent`).toContain(rows.get(id)?.status);
      }
      for (const variable of destination.env) {
        expect(destination.register.some((id) => claimed(id, variable)), `${destination.what}: no row it names lists ${variable}`).toBe(true);
      }
    }
    expect(rows.get(IN_CLUSTER)).toBeDefined();

    const NOT_REACHED: Record<string, string> = {
      FILES_S3_PUBLIC_ENDPOINT: "the browser's address of the object store, which the service signs links for and never connects to",
    };
    const reached = filesEgress(loadConfig()).flatMap((d) => d.env);
    const addresses = env.map((e) => e.name).filter((name) => /_(URL|HOST|ENDPOINT|DSN)$/.test(name) && !(name in NOT_REACHED));
    expect(addresses.filter((name) => !reached.includes(name)), "an address the pod is given and no egress row claims").toEqual([]);
    expect(reached.filter((name) => !env.some((e) => e.name === name)), "an egress row whose address the pod is not given").toEqual([]);
  });

  it("is denied every other egress: DNS, the stores, the web app, the agent host and the converter in the cluster, and the model providers on public addresses and 443 alone", async () => {
    const { filesEgress } = await import("./files-egress");
    const { loadConfig } = await import("../config");
    const { CLUSTER_PRIVATE_RANGES } = await import("../platform/ci-runners");
    const pol = await resolve(find(NETPOL, "files-egress").inputs.spec);
    expect(pol.podSelector).toEqual({
      matchExpressions: [{ key: "app.kubernetes.io/name", operator: "In", values: ["files", "files-bulk"] }],
    });
    expect(pol.policyTypes).toEqual(["Egress"]);
    expect(pol.egress).toHaveLength(filesEgress(loadConfig()).length);
    const blocks = pol.egress.flatMap((rule: { to: Array<{ ipBlock?: { cidr: string; except: string[] } }> }) => rule.to).filter((peer: { ipBlock?: unknown }) => peer.ipBlock);
    expect(blocks.map((peer: { ipBlock: { cidr: string } }) => peer.ipBlock.cidr).sort()).toEqual(["0.0.0.0/0", "::/0"]);
    for (const range of CLUSTER_PRIVATE_RANGES) {
      expect(blocks[0].ipBlock.except, range).toContain(range);
    }
    const open = pol.egress.find((rule: { to: Array<{ ipBlock?: unknown }> }) => rule.to.some((peer) => peer.ipBlock));
    expect(open.ports).toEqual([{ protocol: "TCP", port: 443 }]);
    expect(pol.egress[0]).toEqual({
      to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
      ports: [
        { protocol: "UDP", port: 53 },
        { protocol: "TCP", port: 53 },
      ],
    });
    expect(env.find((e) => e.name === "BYOK_ALLOW_PRIVATE_BASE_URLS")?.value).toBe("false");
  });

  it("tells the listeners at the same paths Compose does", () => {
    const compose = load(readFileSync(join(__dirname, "..", "..", "..", "compose", "docker-compose.yaml"), "utf8")) as {
      services: { files: { environment: Record<string, string> } };
    };
    const told = compose.services.files.environment;
    expect(told.FILES_CHANGES_URL).toContain(FILES_CHANGES_PATH);
    expect(told.FILES_AGENT_CHANGES_URL).toContain(FILES_AGENT_CHANGES_PATH);
  });
});

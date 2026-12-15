import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COPY_SCRIPT, MOVE_SCRIPT, VOLUME_MOVE, storeEnv, type MovedStore } from "./volume-move";

type Pvc = {
  class: string;
  size: string;
  volume: string;
  labels: Record<string, string>;
  annotations?: Record<string, string>;
  ownerReferences?: unknown[];
  deleting?: boolean;
};
type Pv = { annotations: Record<string, string>; reclaim: string; claim: string | null; size?: string };
type Store = { annotations: Record<string, string>; labels: Record<string, string>; instances: number };
type Cluster = {
  pvcs: Record<string, Pvc>;
  pvs: Record<string, Pv>;
  sts: Record<string, number>;
  stsClass: Record<string, string>;
  pods: Record<string, string>;
  podLabels: Record<string, Record<string, string>>;
  mounts: Record<string, string[]>;
  stores: Record<string, Store>;
  copySecurity: Record<string, unknown>;
  nextPv: number;
  failCopy: boolean;
};

const FAKE_KUBECTL = String.raw`#!/usr/bin/env node
const fs = require("fs");
const file = process.env.FAKE_CLUSTER;
const s = JSON.parse(fs.readFileSync(file, "utf8"));
let a = process.argv.slice(2);
if (a[0] === "-n") a = a.slice(2);
fs.appendFileSync(file + ".log", a.join(" ") + "\n");
const save = () => fs.writeFileSync(file, JSON.stringify(s));
const drop = (pv) => { delete s.pvs[pv]; fs.appendFileSync(file + ".log", "pv-deleted " + pv + "\n"); };
const out = (v) => process.stdout.write(typeof v === "string" ? v : JSON.stringify(v));
const flag = (name) => { const i = a.indexOf(name); return i < 0 ? undefined : a[i + 1]; };
const jsonpath = (a.find((x) => x.startsWith("jsonpath=")) || (flag("-o") || "")).replace(/^jsonpath=/, "");
const stdin = () => JSON.parse(fs.readFileSync(0, "utf8"));
const matches = (labels, selector) => selector.split(",").every((term) => {
  const [key, value] = term.split("=");
  return value === undefined ? key in labels : labels[key] === value;
});
const runPod = (pod, claim, labels) => { s.pods[pod] = "Running"; s.mounts[pod] = [claim]; s.podLabels[pod] = labels; };
const scale = (name, n) => {
  s.sts[name] = n;
  for (const p of Object.keys(s.pods)) if (p.startsWith(name + "-") && /-\d+$/.test(p)) { delete s.pods[p]; delete s.mounts[p]; }
  for (let i = 0; i < n; i++) {
    const claim = process.env.CLAIM + "-" + name + "-" + i;
    if (!s.pvcs[claim]) s.pvcs[claim] = { class: s.stsClass[name] || "template", size: "1Gi", volume: "empty", labels: {} };
    runPod(name + "-" + i, claim, {});
  }
};
const [verb, kind, name] = a;
const named = name && !name.startsWith("-");
if (verb === "get" && kind === "pvc" && !named) {
  return out(Object.keys(s.pvcs).filter((n) => matches(s.pvcs[n].labels, flag("-l"))).map((n) => n + "\n").join(""));
}
if (verb === "get" && kind === "pvc") {
  const p = s.pvcs[name];
  if (!p) process.exit(1);
  if (flag("-o") === "json") return out({ metadata: { labels: p.labels, annotations: p.annotations, ownerReferences: p.ownerReferences } });
  return out({ "{.metadata.deletionTimestamp}": p.deleting ? "2026-12-15T12:21:08Z" : "", "{.spec.storageClassName}": p.class, "{.spec.resources.requests.storage}": p.size, "{.spec.volumeName}": p.volume }[jsonpath] ?? "");
}
if (verb === "get" && kind === "pv" && named) {
  const v = s.pvs[name];
  if (!v) process.exit(1);
  if (flag("-o") === "json") return out({ metadata: { name, annotations: v.annotations } });
  return out(v.size);
}
if (verb === "get" && kind === "pv") return out({ items: Object.entries(s.pvs).map(([n, v]) => ({ metadata: { name: n, annotations: v.annotations } })) });
if (verb === "get" && kind === "sts") {
  if (!(name in s.sts)) process.exit(1);
  return out(jsonpath.includes("volumeClaimTemplates") ? s.stsClass[name] : String(s.sts[name]));
}
if (verb === "get" && kind === "pods") {
  const pods = Object.keys(s.pods).filter((p) => matches(s.podLabels[p] || {}, flag("-l")));
  if (flag("-o") === "name") return out(pods.map((p) => "pod/" + p + "\n").join(""));
  return out({ items: pods.map(() => ({ status: { conditions: [{ type: "Ready", status: "True" }] } })) });
}
if (verb === "get" && kind === "pod") { if (!(name in s.pods)) process.exit(1); return out(s.pods[name]); }
if (verb === "get" && kind === process.env.RESOURCE) {
  const r = s.stores[name];
  if (flag("-o") === "json") return out({ metadata: { annotations: r.annotations, labels: r.labels } });
  return out(String(r.instances));
}
if (verb === "patch" && kind === process.env.RESOURCE) {
  const r = s.stores[name];
  const patch = JSON.parse(flag("-p")).metadata;
  for (const field of ["annotations", "labels"]) for (const [key, value] of Object.entries(patch[field] ?? {})) {
    if (value === null) delete r[field][key]; else r[field][key] = value;
  }
  if (process.env.KIND === "cnpg") {
    const instances = Object.keys(s.pvcs).filter((n) => s.pvcs[n].labels["cnpg.io/cluster"] === name);
    if (r.annotations["cnpg.io/hibernation"] === "on") for (const p of instances) { delete s.pods[p]; delete s.mounts[p]; }
    else for (const p of instances) if (!s.pods[p]) runPod(p, p, { "cnpg.io/cluster": name, "cnpg.io/instanceName": p });
  }
  if (process.env.KIND === "rabbitmq" && r.labels["rabbitmq.com/pauseReconciliation"] !== "true" && !(process.env.STS in s.sts)) {
    s.stsClass[process.env.STS] = process.env.CLASS;
    const running = Object.keys(s.pods).filter((p) => p.startsWith(process.env.STS + "-")).length;
    if (running) s.sts[process.env.STS] = Number(process.env.REPLICAS); else scale(process.env.STS, Number(process.env.REPLICAS));
  }
  return save();
}
if (verb === "scale") {
  scale(name, Number(a.find((x) => x.startsWith("--replicas=")).split("=")[1]));
  return save();
}
if (verb === "delete" && kind === "sts") {
  if (!a.includes("--cascade=orphan")) process.exit(1);
  delete s.sts[name];
  delete s.stsClass[name];
  return save();
}
if (verb === "apply" || verb === "create") {
  const o = stdin();
  if (o.kind === "Pod") {
    if (s.pods[o.metadata.name]) process.exit(1);
    s.pods[o.metadata.name] = s.failCopy ? "Failed" : "Succeeded";
    s.mounts[o.metadata.name] = o.spec.volumes.map((v) => v.persistentVolumeClaim.claimName);
    s.copySecurity[o.metadata.name] = { pod: o.spec.securityContext, container: o.spec.containers[0].securityContext };
    return save();
  }
  if (s.pvcs[o.metadata.name]) process.exit(1);
  let pv = o.spec.volumeName;
  const size = o.spec.resources.requests.storage;
  if (pv) { if (!s.pvs[pv] || s.pvs[pv].claim || (s.pvs[pv].size && s.pvs[pv].size !== size)) process.exit(1); }
  else { pv = "pv-" + s.nextPv++; s.pvs[pv] = { annotations: {}, reclaim: "Delete", claim: null, size }; }
  s.pvs[pv].claim = o.metadata.name;
  const { labels = {}, annotations, ownerReferences } = o.metadata;
  s.pvcs[o.metadata.name] = { class: o.spec.storageClassName, size, volume: pv, labels, annotations, ownerReferences };
  return save();
}
if (verb === "delete" && kind === "pvc") {
  const p = s.pvcs[name];
  if (!p) return;
  const user = Object.keys(s.mounts).find((pod) => s.mounts[pod].includes(name));
  if (user) { process.stderr.write("timed out: pod " + user + " still mounts " + name + ", even finished\n"); process.exit(1); }
  delete s.pvcs[name];
  s.pvs[p.volume].claim = "released:" + name;
  if (s.pvs[p.volume].reclaim === "Delete") drop(p.volume);
  return save();
}
if (verb === "wait" && kind === "--for=delete" && name.startsWith("pvc/")) { if (s.pvcs[name.slice(4)]) process.exit(1); return; }
if (verb === "delete" && kind === "pod") { delete s.pods[name]; delete s.mounts[name]; return save(); }
if (verb === "patch" && kind === "pv") {
  const body = flag("-p");
  if (!s.pvs[name]) process.exit(1);
  if (body.includes("claimRef")) s.pvs[name].claim = null;
  else {
    const patch = JSON.parse(body);
    for (const [key, value] of Object.entries(patch.metadata?.annotations ?? {})) {
      if (value === null) delete s.pvs[name].annotations[key]; else s.pvs[name].annotations[key] = value;
    }
    if (patch.spec?.persistentVolumeReclaimPolicy) s.pvs[name].reclaim = patch.spec.persistentVolumeReclaimPolicy;
  }
  if (s.pvs[name].reclaim === "Delete" && String(s.pvs[name].claim).startsWith("released:")) drop(name);
  return save();
}
if (verb === "annotate") {
  const rest = a.filter((x) => x !== "--overwrite");
  const pv = s.pvs[rest[2]];
  const [key, value] = rest[3].endsWith("-") ? [rest[3].slice(0, -1), undefined] : rest[3].split("=");
  if (value === undefined) delete pv.annotations[key]; else pv.annotations[key] = value;
  return save();
}
`;

let dir: string;
const clusterFile = () => join(dir, "cluster.json");
const read = (): Cluster => JSON.parse(readFileSync(clusterFile(), "utf8"));
const calls = () => readFileSync(clusterFile() + ".log", "utf8").trim().split("\n");

function cluster(pvcs: Record<string, Partial<Pvc>>, extra: Partial<Cluster> = {}): void {
  const state: Cluster = {
    pvcs: {},
    pvs: {},
    sts: {},
    stsClass: {},
    pods: {},
    podLabels: {},
    mounts: {},
    stores: {},
    copySecurity: {},
    nextPv: 100,
    failCopy: false,
    ...extra,
  };
  for (const [name, p] of Object.entries(pvcs)) {
    const volume = `old-${name}`;
    state.pvcs[name] = { class: "single-replica", size: "20Gi", volume, labels: { app: "x" }, ...p };
    state.pvs[volume] = { annotations: {}, reclaim: "Delete", claim: name, size: state.pvcs[name].size };
  }
  writeFileSync(clusterFile(), JSON.stringify(state));
  writeFileSync(clusterFile() + ".log", "");
}

function moveStore(kind: MovedStore, name: string, replicas: number, size: string, bytes: number) {
  return spawnSync("bash", ["-c", MOVE_SCRIPT], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_CLUSTER: clusterFile(),
      NS: "app",
      KIND: kind,
      WORKLOAD: name,
      ...storeEnv(kind, name, undefined),
      CLASS: "premium",
      SIZE: size,
      WANT_BYTES: String(bytes),
      REPLICAS: String(replicas),
      COPY_IMAGE: VOLUME_MOVE.copyImage,
      COPY_SCRIPT,
      NODE_SELECTOR: "{}",
      CLAIM_ANNOTATION: VOLUME_MOVE.claimAnnotation,
      OF_ANNOTATION: VOLUME_MOVE.ofAnnotation,
      META_ANNOTATION: VOLUME_MOVE.metaAnnotation,
      REPLACED_ANNOTATION: VOLUME_MOVE.replacedAnnotation,
    },
  });
}

const move = (sts: string, replicas: number, size: string, bytes: number) => moveStore("statefulset", sts, replicas, size, bytes);

const GI = 2 ** 30;

describe("the volume move", { timeout: 60_000 }, () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "volume-move-"));
    writeFileSync(join(dir, "kubectl"), FAKE_KUBECTL);
    chmodSync(join(dir, "kubectl"), 0o755);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("leaves a volume alone that is on the class at no more than the size, and a smaller one too", () => {
    cluster({ "data-qdrant-0": { class: "premium", size: "5Gi" }, "data-qdrant-1": { class: "premium", size: "2Gi" } }, { sts: { qdrant: 2 } });
    const run = move("qdrant", 2, "5Gi", 5 * GI);
    expect(run.status, run.stderr).toBe(0);
    expect(calls().filter((c) => c.startsWith("scale"))).toEqual([]);
    expect(read().pvcs["data-qdrant-0"].volume).toBe("old-data-qdrant-0");
  });

  it("moves a volume to the class and size, keeps its labels, and releases the old one once the store is back", () => {
    cluster({ "data-qdrant-0": {} }, { sts: { qdrant: 1 } });
    const run = move("qdrant", 1, "5Gi", 5 * GI);
    expect(run.status, run.stdout + run.stderr).toBe(0);
    const s = read();
    expect(s.pvcs["data-qdrant-0"]).toMatchObject({ class: "premium", size: "5Gi", volume: "pv-100", labels: { app: "x" } });
    expect(s.pvs["pv-100"]).toMatchObject({ reclaim: "Delete", claim: "data-qdrant-0", annotations: {} });
    expect(s.pvs["old-data-qdrant-0"]).toBeUndefined();
    expect(s.pvcs["data-qdrant-0-next"]).toBeUndefined();
    expect(s.sts.qdrant).toBe(1);
    expect(calls().indexOf("scale sts qdrant --replicas=0")).toBeLessThan(calls().indexOf("scale sts qdrant --replicas=1"));
    expect(calls().indexOf("pv-deleted old-data-qdrant-0"), "the old volume outlives its claim until the store is back").toBeGreaterThan(
      calls().indexOf("rollout status sts/qdrant --timeout=20m"),
    );
  });

  it("shrinks every peer of a three-peer store in one stop", () => {
    cluster(
      { "data-qdrant-0": { class: "premium", size: "100Gi" }, "data-qdrant-1": { class: "premium", size: "100Gi" }, "data-qdrant-2": { class: "premium", size: "100Gi" } },
      { sts: { qdrant: 3 } },
    );
    const run = move("qdrant", 3, "20Gi", 20 * GI);
    expect(run.status, run.stdout + run.stderr).toBe(0);
    const s = read();
    for (const i of [0, 1, 2]) expect(s.pvcs[`data-qdrant-${i}`]).toMatchObject({ class: "premium", size: "20Gi" });
    expect(calls().filter((c) => c.startsWith("scale"))).toEqual(["scale sts qdrant --replicas=0", "scale sts qdrant --replicas=3"]);
  });

  it("keeps the old volume and restarts the store when a copy fails", () => {
    cluster({ "data-clickhouse-0": { size: "50Gi" } }, { sts: { clickhouse: 1 }, failCopy: true });
    const run = move("clickhouse", 1, "20Gi", 20 * GI);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain("the copy of data-clickhouse-0 failed");
    const s = read();
    expect(s.pvcs["data-clickhouse-0"].volume).toBe("old-data-clickhouse-0");
    expect(s.pvcs["data-clickhouse-0-next"]).toBeUndefined();
    expect(s.sts.clickhouse).toBe(1);
  });

  it("finishes a move a failed run left with the claim deleted, and only then starts the store", () => {
    cluster({}, { sts: { seaweedfs: 0 } });
    const s = read();
    s.pvs["pv-7"] = { annotations: { [VOLUME_MOVE.claimAnnotation]: "app/data-seaweedfs-0" }, reclaim: "Retain", claim: "released:data-seaweedfs-0-next", size: "30Gi" };
    writeFileSync(clusterFile(), JSON.stringify(s));
    const run = move("seaweedfs", 1, "30Gi", 30 * GI);
    expect(run.status, run.stdout + run.stderr).toBe(0);
    const after = read();
    expect(after.pvcs["data-seaweedfs-0"]).toMatchObject({ volume: "pv-7", class: "premium" });
    expect(after.pvs["pv-7"]).toMatchObject({ reclaim: "Delete", annotations: {} });
    expect(after.sts.seaweedfs).toBe(1);
  });

  it("clears what a stuck run left, a finished copy pod, its claim and an unswapped copy, before copying again", () => {
    cluster({ "data-seaweedfs-0": {} }, { sts: { seaweedfs: 0 } });
    const s = read();
    s.pvcs["data-seaweedfs-0-next"] = { class: "premium", size: "30Gi", volume: "pv-7", labels: {} };
    s.pvs["pv-7"] = { annotations: { [VOLUME_MOVE.claimAnnotation]: "app/data-seaweedfs-0" }, reclaim: "Retain", claim: "data-seaweedfs-0-next", size: "30Gi" };
    s.pods["move-data-seaweedfs-0"] = "Succeeded";
    s.mounts["move-data-seaweedfs-0"] = ["data-seaweedfs-0", "data-seaweedfs-0-next"];
    writeFileSync(clusterFile(), JSON.stringify(s));
    const run = move("seaweedfs", 1, "30Gi", 30 * GI);
    expect(run.status, run.stdout + run.stderr).toBe(0);
    const after = read();
    expect(after.pvcs["data-seaweedfs-0"]).toMatchObject({ volume: "pv-100", class: "premium" });
    expect(after.pvs["pv-7"]).toBeUndefined();
    expect(after.pvs["old-data-seaweedfs-0"]).toBeUndefined();
    expect(Object.keys(after.pods)).toEqual(["seaweedfs-0"]);
    expect(after.sts.seaweedfs).toBe(1);
  });

  it("never starts a store while one of its claims is being deleted, whose volume the template would recreate empty", () => {
    cluster({ "data-qdrant-0": { class: "premium", size: "5Gi", deleting: true } }, { sts: { qdrant: 0 } });
    const run = move("qdrant", 1, "5Gi", 5 * GI);
    expect(run.status).not.toBe(0);
    expect(read().sts.qdrant).toBe(0);
    expect(calls().filter((c) => c.startsWith("scale"))).toEqual([]);
  });

  it("never starts a store on an empty volume while a claim is missing", () => {
    cluster({ "data-qdrant-0": { class: "premium", size: "5Gi" } }, { sts: { qdrant: 0 } });
    const run = move("qdrant", 2, "5Gi", 5 * GI);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain("data-qdrant-1 is missing");
    expect(read().sts.qdrant).toBe(0);
  });

  describe("of a CNPG cluster", () => {
    const owner = [{ apiVersion: "postgresql.cnpg.io/v1", kind: "Cluster", name: "app-pg", uid: "u-1", controller: true }];
    const labels = { "cnpg.io/cluster": "app-pg", "cnpg.io/instanceName": "app-pg-1", "cnpg.io/pvcRole": "PG_DATA" };
    const running = {
      pods: { "app-pg-1": "Running" },
      podLabels: { "app-pg-1": { "cnpg.io/cluster": "app-pg", "cnpg.io/instanceName": "app-pg-1" } },
      mounts: { "app-pg-1": ["app-pg-1"] },
    };

    it("copies an instance's volume while the cluster hibernates, keeping what CNPG reads off the claim", () => {
      const annotations = { "cnpg.io/nodeSerial": "1", "cnpg.io/pvcStatus": "ready", "pv.kubernetes.io/bind-completed": "yes" };
      cluster(
        { "app-pg-1": { size: "10Gi", labels, annotations, ownerReferences: owner } },
        { ...running, stores: { "app-pg": { annotations: {}, labels: {}, instances: 1 } } },
      );
      const run = moveStore("cnpg", "app-pg", 1, "10Gi", 10 * GI);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      const s = read();
      expect(s.pvcs["app-pg-1"]).toEqual({
        class: "premium",
        size: "10Gi",
        volume: "pv-100",
        labels,
        annotations: { "cnpg.io/nodeSerial": "1", "cnpg.io/pvcStatus": "ready" },
        ownerReferences: owner,
      });
      expect(s.stores["app-pg"].annotations, "the cluster wakes up").toEqual({});
      expect(s.pods["app-pg-1"]).toBe("Running");
      expect(s.pvs["pv-100"].annotations).toEqual({});
      expect(s.pvs["old-app-pg-1"]).toBeUndefined();
      expect(s.copySecurity["move-app-pg-1"], "a restricted namespace admits the copy, and it can read the data as postgres").toMatchObject({
        pod: { runAsNonRoot: true, runAsUser: 26, fsGroup: 26, seccompProfile: { type: "RuntimeDefault" } },
        container: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
      });
      const hibernated = calls().findIndex((c) => c.includes('"cnpg.io/hibernation": "on"'));
      expect(hibernated).toBeGreaterThanOrEqual(0);
      expect(hibernated).toBeLessThan(calls().indexOf("delete pvc app-pg-1-next --ignore-not-found --timeout=5m"));
    });

    it("leaves a volume on the class alone even when it is larger than the cluster asks, since CNPG cannot shrink one", () => {
      cluster({ "app-pg-1": { class: "premium", size: "30Gi", labels } }, { ...running, stores: { "app-pg": { annotations: {}, labels: {}, instances: 1 } } });
      const run = moveStore("cnpg", "app-pg", 1, "10Gi", 10 * GI);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(read().pvcs["app-pg-1"].volume).toBe("old-app-pg-1");
      expect(calls().filter((c) => c.startsWith("patch clusters"))).toEqual([]);
    });

    it("finishes a swap a failed run left, finding the claim from its copy, then wakes the cluster", () => {
      cluster({}, { stores: { "app-pg": { annotations: { "cnpg.io/hibernation": "on" }, labels: {}, instances: 1 } } });
      const s = read();
      s.pvs["pv-7"] = {
        annotations: {
          [VOLUME_MOVE.claimAnnotation]: "app/app-pg-1",
          [VOLUME_MOVE.ofAnnotation]: "app/app-pg",
          [VOLUME_MOVE.metaAnnotation]: JSON.stringify({ labels, annotations: { "cnpg.io/nodeSerial": "1" }, ownerReferences: owner }),
        },
        reclaim: "Retain",
        claim: "released:app-pg-1-next",
        size: "10Gi",
      };
      writeFileSync(clusterFile(), JSON.stringify(s));
      const run = moveStore("cnpg", "app-pg", 1, "10Gi", 10 * GI);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      const after = read();
      expect(after.pvcs["app-pg-1"]).toMatchObject({ volume: "pv-7", class: "premium", labels, ownerReferences: owner });
      expect(after.pvs["pv-7"]).toMatchObject({ reclaim: "Delete", annotations: {} });
      expect(after.stores["app-pg"].annotations).toEqual({});
      expect(after.pods["app-pg-1"]).toBe("Running");
    });
  });

  describe("of a RabbitMQ cluster", () => {
    const sts = "hatchet-rabbitmq-server";
    const peers = [0, 1, 2].map((i) => `${sts}-${i}`);
    const running = {
      sts: { [sts]: 3 },
      stsClass: { [sts]: "single-replica" },
      pods: Object.fromEntries(peers.map((p) => [p, "Running"])),
      mounts: Object.fromEntries(peers.map((p) => [p, [`persistence-${p}`]])),
      stores: { "hatchet-rabbitmq": { annotations: {}, labels: {}, instances: 3 } },
    };

    it("pauses the operator, copies every node's volume, and has the operator rebuild the StatefulSet on the class", () => {
      cluster(Object.fromEntries(peers.map((p) => [`persistence-${p}`, { size: "10Gi" }])), running);
      const run = moveStore("rabbitmq", "hatchet-rabbitmq", 3, "10Gi", 10 * GI);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      const s = read();
      for (const p of peers) expect(s.pvcs[`persistence-${p}`]).toMatchObject({ class: "premium", size: "10Gi", labels: { app: "x" } });
      expect(s.sts[sts]).toBe(3);
      expect(s.stsClass[sts], "a lost claim would come back on the class").toBe("premium");
      expect(s.stores["hatchet-rabbitmq"].labels).toEqual({});
      const paused = calls().findIndex((c) => c.includes('"rabbitmq.com/pauseReconciliation": "true"'));
      expect(paused).toBeGreaterThanOrEqual(0);
      expect(paused, "the operator would scale it straight back up").toBeLessThan(calls().indexOf(`scale sts ${sts} --replicas=0`));
      expect(calls().filter((c) => c.startsWith("scale"))).toEqual([`scale sts ${sts} --replicas=0`]);
    });

    it("rebuilds a StatefulSet whose template still names the old class without stopping a node", () => {
      cluster(Object.fromEntries(peers.map((p) => [`persistence-${p}`, { class: "premium", size: "10Gi" }])), running);
      const run = moveStore("rabbitmq", "hatchet-rabbitmq", 3, "10Gi", 10 * GI);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      const s = read();
      expect(s.stsClass[sts]).toBe("premium");
      expect(Object.keys(s.pods)).toEqual(peers);
      expect(calls().filter((c) => c.startsWith("scale"))).toEqual([]);
    });
  });
});

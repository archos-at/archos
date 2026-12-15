import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COPY_SCRIPT, MOVE_SCRIPT, VOLUME_MOVE } from "./volume-move";

type Pvc = { class: string; size: string; volume: string; labels: Record<string, string>; deleting?: boolean };
type Pv = { annotations: Record<string, string>; reclaim: string; claim: string | null };
type Cluster = {
  pvcs: Record<string, Pvc>;
  pvs: Record<string, Pv>;
  sts: Record<string, number>;
  pods: Record<string, string>;
  mounts: Record<string, string[]>;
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
const [verb, kind, name] = a;
if (verb === "get" && kind === "pvc") {
  const p = s.pvcs[name];
  if (!p) process.exit(1);
  if (flag("-o") === "json") return out({ metadata: { labels: p.labels } });
  return out({ "{.metadata.deletionTimestamp}": p.deleting ? "2026-12-15T12:21:08Z" : "", "{.spec.storageClassName}": p.class, "{.spec.resources.requests.storage}": p.size, "{.spec.volumeName}": p.volume }[jsonpath] ?? "");
}
if (verb === "get" && kind === "pv") return out({ items: Object.entries(s.pvs).map(([n, v]) => ({ metadata: { name: n, annotations: v.annotations } })) });
if (verb === "get" && kind === "sts") return out(String(s.sts[name]));
if (verb === "get" && kind === "pod") { if (!(name in s.pods)) process.exit(1); return out(s.pods[name]); }
if (verb === "scale") {
  const n = Number(a.find((x) => x.startsWith("--replicas=")).split("=")[1]);
  s.sts[name] = n;
  for (const p of Object.keys(s.pods)) if (p.startsWith(name + "-") && /-\d+$/.test(p)) { delete s.pods[p]; delete s.mounts[p]; }
  for (let i = 0; i < n; i++) {
    if (!s.pvcs["data-" + name + "-" + i]) { s.pvcs["data-" + name + "-" + i] = { class: "template", size: "1Gi", volume: "empty", labels: {} }; }
    s.pods[name + "-" + i] = "Running";
    s.mounts[name + "-" + i] = ["data-" + name + "-" + i];
  }
  return save();
}
if (verb === "apply" || verb === "create") {
  const o = stdin();
  if (o.kind === "Pod") {
    if (s.pods[o.metadata.name]) process.exit(1);
    s.pods[o.metadata.name] = s.failCopy ? "Failed" : "Succeeded";
    s.mounts[o.metadata.name] = o.spec.volumes.map((v) => v.persistentVolumeClaim.claimName);
    return save();
  }
  if (s.pvcs[o.metadata.name]) process.exit(1);
  let pv = o.spec.volumeName;
  if (pv) { if (!s.pvs[pv] || s.pvs[pv].claim) process.exit(1); }
  else { pv = "pv-" + s.nextPv++; s.pvs[pv] = { annotations: {}, reclaim: "Delete", claim: null, class: o.spec.storageClassName, size: o.spec.resources.requests.storage }; }
  s.pvs[pv].claim = o.metadata.name;
  s.pvcs[o.metadata.name] = { class: o.spec.storageClassName, size: o.spec.resources.requests.storage, volume: pv, labels: o.metadata.labels || {} };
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
  const state: Cluster = { pvcs: {}, pvs: {}, sts: {}, pods: {}, mounts: {}, nextPv: 100, failCopy: false, ...extra };
  for (const [name, p] of Object.entries(pvcs)) {
    const volume = `old-${name}`;
    state.pvcs[name] = { class: "single-replica", size: "20Gi", volume, labels: { app: "x" }, ...p };
    state.pvs[volume] = { annotations: {}, reclaim: "Delete", claim: name };
  }
  writeFileSync(clusterFile(), JSON.stringify(state));
  writeFileSync(clusterFile() + ".log", "");
}

function move(sts: string, replicas: number, size: string, bytes: number) {
  return spawnSync("bash", ["-c", MOVE_SCRIPT], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_CLUSTER: clusterFile(),
      NS: "grid",
      STS: sts,
      CLAIM: "data",
      CLASS: "premium",
      SIZE: size,
      WANT_BYTES: String(bytes),
      REPLICAS: String(replicas),
      COPY_IMAGE: VOLUME_MOVE.copyImage,
      COPY_SCRIPT,
      NODE_SELECTOR: "{}",
      CLAIM_ANNOTATION: VOLUME_MOVE.claimAnnotation,
      REPLACED_ANNOTATION: VOLUME_MOVE.replacedAnnotation,
    },
  });
}

const GI = 2 ** 30;

describe("the volume move", () => {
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
    s.pvs["pv-7"] = { annotations: { [VOLUME_MOVE.claimAnnotation]: "grid/data-seaweedfs-0" }, reclaim: "Retain", claim: "released:data-seaweedfs-0-next" };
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
    s.pvs["pv-7"] = { annotations: { [VOLUME_MOVE.claimAnnotation]: "grid/data-seaweedfs-0" }, reclaim: "Retain", claim: "data-seaweedfs-0-next" };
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
});

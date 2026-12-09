import { execFileSync } from "node:child_process";
import { describe, it, expect, beforeAll } from "vitest";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "../test-support/stack-config";
import { snapshotScript } from "./qdrant";

type Env = { name: string; value?: string };
type Pod = {
  affinity: { podAntiAffinity: Record<string, unknown> };
  containers: Array<{ args: string[]; env: Env[] }>;
};
const RESOURCES: Array<{ type: string; name: string; inputs: unknown }> = [];

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      RESOURCES.push({ type: args.type, name: args.name, inputs: args.inputs });
      return { id: `${args.name}-id`, state: args.inputs };
    },
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

function resolve<T>(value: pulumi.Input<T>): Promise<T> {
  return new Promise((done) => pulumi.output(value).apply((v) => done(v as T)));
}

describe("qdrant, one peer", () => {
  let pod: Pod;

  beforeAll(async () => {
    const { loadConfig } = await import("../config");
    const { installQdrant } = await import("./qdrant");
    pulumi.runtime.setAllConfig({ ...baseStackConfig(), "grid-oib:qdrantReplicas": "1" });
    const qdrant = installQdrant(loadConfig(), new k8s.Provider("test", {}), "grid", "http://seaweedfs:8333");
    await Promise.all([qdrant.statefulSet.id, qdrant.service.id, qdrant.snapshotCronJob.id].map(resolve));
    const sts = RESOURCES.find((r) => r.type === "kubernetes:apps/v1:StatefulSet" && r.name === "qdrant");
    pod = (await resolve(sts!.inputs as { spec: { template: { spec: Pod } } })).spec.template.spec;
  });

  it("starts without cluster mode, a p2p URI or internal auth", () => {
    const [container] = pod.containers;
    const env = Object.fromEntries(container.env.map((e) => [e.name, e.value]));
    expect(container.args[0]).toMatch(/exec \.\/entrypoint\.sh$/);
    expect(container.args[0]).not.toContain("--uri");
    expect(env.QDRANT__CLUSTER__ENABLED).toBe("false");
    expect("QDRANT__SERVICE__ENFORCE_INTERNAL_AUTH" in env).toBe(false);
  });

  it("prefers a node of its own rather than requiring one", () => {
    expect(Object.keys(pod.affinity.podAntiAffinity)).toEqual(["preferredDuringSchedulingIgnoredDuringExecution"]);
  });

  it("gets no disruption budget, like every single-replica workload", () => {
    expect(RESOURCES.filter((r) => r.type === "kubernetes:policy/v1:PodDisruptionBudget")).toEqual([]);
  });

  it("snapshots its one peer", async () => {
    const cron = RESOURCES.find((r) => r.type === "kubernetes:batch/v1:CronJob" && r.name === "qdrant-snapshot");
    const spec = await resolve(
      cron!.inputs as { spec: { jobTemplate: { spec: { template: { spec: { containers: Array<{ env: Env[] }> } } } } } },
    );
    const env = spec.spec.jobTemplate.spec.template.spec.containers[0].env;
    expect(env.find((e) => e.name === "PEERS")?.value).toBe("http://qdrant-0.qdrant-headless.grid.svc.cluster.local:6333");
  });
});

describe("the snapshot script's collection listing", () => {
  const namesDef = (): string => {
    const line = snapshotScript().split("\n").find((l) => l.startsWith("names()"));
    if (!line) throw new Error("snapshotScript defines no names()");
    return line;
  };
  const run = (answer: string): string =>
    execFileSync("bash", ["-c", `set -eu -o pipefail\n${namesDef()}\nprintf '%s' '${answer}' | names\necho END`], {
      encoding: "utf8",
    });

  it("lists nothing, successfully, when the cluster has no collections", () => {
    expect(run('{"result":{"collections":[]},"status":"ok"}')).toBe("END\n");
  });

  it("lists every collection name otherwise", () => {
    expect(run('{"result":{"collections":[{"name":"office_v1"},{"name":"piloti_corpus_v1"}]}}')).toBe(
      "office_v1\npiloti_corpus_v1\nEND\n",
    );
  });
});

describe("the snapshot script on a retried run", () => {
  const script = snapshotScript().split("\n");
  const fn = (name: string): string => {
    const start = script.findIndex((l) => l.startsWith(`${name}() {`));
    if (start < 0) throw new Error(`snapshotScript defines no ${name}()`);
    const end = script.findIndex((l, i) => i > start && l === "}");
    return script.slice(start, end + 1).join("\n");
  };
  const line = (prefix: string): string => {
    const found = script.find((l) => l.startsWith(prefix));
    if (!found) throw new Error(`snapshotScript has no line starting ${prefix}`);
    return found;
  };
  const stampOf = (msAgo: number): string => {
    const d = new Date(Date.now() - msAgo);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}-${p(d.getUTCMinutes())}-${p(d.getUTCSeconds())}`;
  };
  const hasRecent = (snapshotNames: string[]): boolean => {
    const answer = JSON.stringify({ result: snapshotNames.map((name) => ({ name })) });
    const program = [
      "set -eu -o pipefail",
      line("names()"),
      line("FRESH_HOURS="),
      line("fresh_cutoff="),
      fn("stamp"),
      fn("recent"),
      fn("has_recent"),
      `q() { printf '%s' '${answer}'; }`,
      'if has_recent "http://peer" office_v1; then echo yes; else echo no; fi',
    ].join("\n");
    return execFileSync("bash", ["-c", program], { encoding: "utf8" }).trim() === "yes";
  };
  const HOUR = 3600 * 1000;

  it("does not snapshot again when one from the last hours exists", () => {
    expect(hasRecent([`office_v1-123-${stampOf(2 * HOUR)}.snapshot`])).toBe(true);
  });

  it("snapshots when the newest is a day old", () => {
    expect(hasRecent([`office_v1-123-${stampOf(25 * HOUR)}.snapshot`])).toBe(false);
  });

  it("snapshots a collection that has none", () => {
    expect(hasRecent([])).toBe(false);
  });
});

describe("the snapshot script's sweep of the bucket", () => {
  const script = snapshotScript().split("\n");
  const fn = (name: string): string => {
    const start = script.findIndex((l) => l.startsWith(`${name}() {`));
    if (start < 0) throw new Error(`snapshotScript defines no ${name}()`);
    const end = script.findIndex((l, i) => i > start && l === "}");
    return script.slice(start, end + 1).join("\n");
  };
  const stampOf = (daysAgo: number): string => {
    const d = new Date(Date.now() - daysAgo * 86_400_000);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}-${p(d.getUTCMinutes())}-${p(d.getUTCSeconds())}`;
  };
  const listing = (keys: string[], truncated: boolean): string =>
    `<ListBucketResult><IsTruncated>${truncated}</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}</ListBucketResult>`;
  // Runs sweep() against a bucket listed in pages; answers the lines it printed. A page is
  // answered only to the listing that asks for it: the prefix, and after the first page the
  // last key of the page before as start-after. The last page ends the listing unless
  // lastTruncated, as from a server that ignores start-after and never ends it.
  const sweep = (pages: string[][], { lastTruncated = false } = {}): string[] => {
    const answers = pages.map((keys, i) => listing(keys, lastTruncated || i < pages.length - 1));
    const base = "http://s3/qdrant-snapshots?list-type=2&prefix=qdrant/snapshots/";
    const urls = pages.map((_, i) => (i === 0 ? base : `${base}&start-after=${pages[i - 1].at(-1)}`));
    const program = [
      "set -eu -o pipefail",
      "RETENTION_DAYS=2",
      script.find((l) => l.startsWith("cutoff="))!,
      "failed=0",
      script.find((l) => l.startsWith("fail()"))!,
      fn("stamp"),
      fn("expired"),
      fn("sweep"),
      "S3_ENDPOINT=http://s3 S3_BUCKET=qdrant-snapshots SNAPSHOTS_PREFIX=qdrant/snapshots/",
      'counter=$(mktemp); echo 0 > "$counter"',
      `answers=(${answers.map((a) => `'${a}'`).join(" ")})`,
      `urls=(${urls.map((u) => `'${u}'`).join(" ")})`,
      // A DELETE answers nothing; each listing the next page, if it asked for that page. The count
      // lives in a file: sweep() lists in a subshell.
      's3() { if [ "$1" = -X ]; then return 0; fi; n=$(cat "$counter"); echo $((n + 1)) > "$counter";',
      '  [ "$1" = "${urls[$n]:-}" ] || { echo "unexpected listing $1" >&2; return 1; }; printf "%s" "${answers[$n]}"; }',
      "sweep",
      'echo "failed=$failed"',
    ].join("\n");
    return execFileSync("bash", ["-c", program], { encoding: "utf8" }).trim().split("\n");
  };

  it("deletes an expired snapshot of a collection Qdrant no longer lists, and keeps a fresh one", () => {
    const gone = `qdrant/snapshots/office_v0/office_v0-1-${stampOf(9)}.snapshot`;
    const fresh = `qdrant/snapshots/office_v1/office_v1-1-${stampOf(0.1)}.snapshot`;
    expect(sweep([[gone, fresh]])).toEqual([`swept ${gone}`, "failed=0"]);
  });

  it("deletes a hand-taken shard snapshot and a checksum past the cutoff", () => {
    const shard = `qdrant/snapshots/office_v1/shards/3/office_v1-shard-3-${stampOf(5)}.snapshot`;
    const checksum = `qdrant/snapshots/office_v1/office_v1-1-${stampOf(5)}.snapshot.checksum`;
    expect(sweep([[shard, checksum]])).toEqual([`swept ${shard}`, `swept ${checksum}`, "failed=0"]);
  });

  it("leaves a key without a timestamp alone", () => {
    expect(sweep([["qdrant/snapshots/office_v1/notes.txt"]])).toEqual(["failed=0"]);
  });

  it("follows a truncated listing to its next page", () => {
    const first = `qdrant/snapshots/a/a-1-${stampOf(3)}.snapshot`;
    const second = `qdrant/snapshots/b/b-1-${stampOf(3)}.snapshot`;
    expect(sweep([[first], [second]])).toEqual([`swept ${first}`, `swept ${second}`, "failed=0"]);
  });

  it("stops with a failure when a listing does not move past its last key", () => {
    const stuck = `qdrant/snapshots/a/a-1-${stampOf(0.1)}.snapshot`;
    expect(sweep([[stuck], [stuck]], { lastTruncated: true }).at(-1)).toBe("failed=1");
  });

  it("runs only when every snapshot of the run succeeded", () => {
    expect(script).toContain('if [ "$failed" -eq 0 ]; then sweep; else echo "not sweeping: a snapshot failed"; fi');
  });
});

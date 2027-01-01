import { describe, it, expect, beforeAll, vi } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { type PodRequest, captureResources, podRequests, renderProgram, stackConfig } from "./src/test-support/render-stack";

const RESOURCES = captureResources();

type Size = { millicores: number; mebibytes: number };
type Pod = Size & { name: string; apart: boolean };

// A node's allocatable, and `unrequested`, the most memory one held outside pods with a request (kubelet, containerd, Cilium, Velero's agent): measured on prod 2026-12-28.
const NODES = {
  Node: { size: { millicores: 4000, mebibytes: 15892 }, unrequested: 4396 },
  data: { size: { millicores: 8000, mebibytes: 31994 }, unrequested: 1594 },
} as const;
type Group = keyof typeof NODES;

// Set in the IPAX console, not in this repo: Node's minimum, and data's fixed size.
const COUNTS: Record<Group, number> = { Node: 4, data: 3 };

// Requests this program does not render: IPAX's pods and the Helm charts' own defaults, read from prod 2026-12-28. None is pinned to a group.
const UNRENDERED: Array<Size & { name: string; replicas: number }> = [
  { name: "envoy-gateway", replicas: 1, millicores: 100, mebibytes: 256 },
  { name: "envoy-ratelimit", replicas: 1, millicores: 100, mebibytes: 512 },
  { name: "envoy-shutdown-manager", replicas: 2, millicores: 10, mebibytes: 32 },
  { name: "rabbitmq-cluster-operator", replicas: 1, millicores: 200, mebibytes: 500 },
  { name: "coredns", replicas: 2, millicores: 100, mebibytes: 70 },
  { name: "metrics-server", replicas: 1, millicores: 10, mebibytes: 28 },
];
const NODE_EXPORTER: Size = { millicores: 10, mebibytes: 15 };

const FIX = "lower a request to its measured peak, lower a ceiling, or add a node in the IPAX console and raise its count in COUNTS";

const times = (count: number, pod: Pod): Pod[] => Array.from({ length: count }, () => pod);

function unplaced(pods: Pod[], nodes: number, node: Size): string[] {
  const free = Array.from({ length: nodes }, () => ({ ...node, holds: new Set<string>() }));
  const pending: string[] = [];
  for (const pod of [...pods].sort((a, b) => a.mebibytes - b.mebibytes)) {
    const target = free
      .filter((n) => n.millicores >= pod.millicores && n.mebibytes >= pod.mebibytes && !(pod.apart && n.holds.has(pod.name)))
      .sort((a, b) => b.mebibytes - a.mebibytes)[0];
    if (!target) {
      pending.push(pod.name);
      continue;
    }
    target.millicores -= pod.millicores;
    target.mebibytes -= pod.mebibytes;
    target.holds.add(pod.name);
  }
  return pending;
}

describe("prod's nodes hold what the program requests", () => {
  const groups = Object.keys(COUNTS) as Group[];
  let requests: PodRequest[];

  beforeAll(async () => {
    RESOURCES.length = 0;
    pulumi.runtime.setAllConfig(stackConfig("prod"));
    vi.resetModules();
    await renderProgram(() => import("./index"));
    requests = podRequests(RESOURCES);
  });

  const onGroup = (group: Group, kind: PodRequest["kind"]) =>
    requests.filter((p) => p.kind === kind && (p.group === group || p.group === undefined));
  const podOf = (p: PodRequest): Pod => ({ name: p.pod.split("/").pop()!.split(".")[0], millicores: p.millicores, mebibytes: p.mebibytes, apart: p.apart });
  const running = (group: Group, count: (p: PodRequest) => number = (p) => p.replicas): Pod[] => [
    ...onGroup(group, "steady").flatMap((p) => times(count(p), podOf(p))),
    ...UNRENDERED.flatMap(({ replicas, ...pod }) => times(replicas, { ...pod, apart: false })),
  ];
  const surge = (group: Group): Pod[] => onGroup(group, "steady").filter((p) => p.surges && p.replicas > 0).map(podOf);
  const jobs = (group: Group): Pod[] => onGroup(group, "transient").map(podOf);
  const besideDaemons = (group: Group, reserve = 0): Size => {
    const { size } = NODES[group];
    const daemons = [...requests.filter((p) => p.kind === "daemon"), NODE_EXPORTER];
    return {
      millicores: daemons.reduce((left, d) => left - d.millicores, size.millicores),
      mebibytes: daemons.reduce((left, d) => left - d.mebibytes, size.mebibytes - reserve),
    };
  };

  it("pins every pod it sizes to one of the groups, or to none", () => {
    expect([...new Set(requests.map((p) => p.group))].filter((g) => g !== undefined).sort()).toEqual([...groups].sort());
  });

  it.each(groups)("on %s with one node lost, beside the memory the nodes use outside requests; what must sit on nodes of its own waits for one", (group) => {
    const left = COUNTS[group] - 1;
    const waits = onGroup(group, "steady").filter((p) => p.apart).flatMap((p) => times(Math.max(0, p.replicas - left), podOf(p)));
    expect(unplaced(running(group), left, besideDaemons(group, NODES[group].unrequested)).sort(), FIX).toEqual(waits.map((p) => p.name).sort());
    for (const p of onGroup(group, "steady").filter((p) => p.apart && p.replicas > 1)) expect(left, p.pod).toBeGreaterThan(p.replicas / 2);
  });

  it.each(groups)("on %s while a deploy surges every workload and runs every Job at once", (group) => {
    expect(unplaced([...running(group), ...surge(group), ...jobs(group)], COUNTS[group], besideDaemons(group)), FIX).toEqual([]);
  });

  it.each(groups)("on %s with every autoscaler at its ceiling", (group) => {
    expect(unplaced(running(group, (p) => p.maxReplicas), COUNTS[group], besideDaemons(group)), FIX).toEqual([]);
  });
});

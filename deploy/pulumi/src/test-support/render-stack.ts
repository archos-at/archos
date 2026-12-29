import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import * as pulumi from "@pulumi/pulumi";
import { quantityBytes } from "../config/quantity";
import { cpuMillicores } from "../config/resources";
import { NODE_GROUP_LABEL } from "../constants";
import { SIGNING_KEYS } from "./app-zone-config";
import { baseStackConfig, langfuseStackConfig } from "./stack-config";

export type Rendered = { type: string; name: string; inputs: Record<string, any> };

const ROOT = join(__dirname, "..", "..");

export function stackFileConfig(stack: "dev" | "prod"): Record<string, string> {
  const doc = load(readFileSync(join(ROOT, `Pulumi.${stack}.yaml`), "utf8")) as { config: Record<string, unknown> };
  return Object.fromEntries(
    Object.entries(doc.config)
      .filter(([, v]) => v !== null && typeof v !== "object")
      .map(([k, v]) => [k, String(v)]),
  );
}

const ESC_SECRETS: Record<string, string> = {
  "grid-oib:cloudflareApiToken": "cf-token", // pragma: allowlist secret
  "grid-oib:err2issueGithubToken": "ghp-test", // pragma: allowlist secret
  "grid-oib:ciRunnersGithubAppPrivateKey": "-----BEGIN PRIVATE KEY-----", // pragma: allowlist secret
  "grid-oib:otelPrimaryApiKey": "otel-key", // pragma: allowlist secret
  "grid-oib:openrouterManagementKey": "or-manage", // pragma: allowlist secret
  "grid-oib:inboundMailSigningKeys": SIGNING_KEYS,
  "grid-oib:jobPayloadKek": "a2VrLWtlay1rZWsta2VrLWtlay1rZWsta2VrLWtlay0=", // pragma: allowlist secret
};

export function stackConfig(stack: "dev" | "prod"): Record<string, string> {
  const file = stackFileConfig(stack);
  const registry: Record<string, string> = file["grid-oib:registryUsername"] ? { "grid-oib:registryPassword": "registry" } : {}; // pragma: allowlist secret
  return { ...baseStackConfig(), ...langfuseStackConfig(), ...ESC_SECRETS, ...registry, ...file };
}

function zoneNames(): Record<string, string> {
  const names: Record<string, string> = {};
  for (const stack of ["dev", "prod"] as const) {
    const file = stackFileConfig(stack);
    for (const prefix of ["dns", "formerDns"]) {
      const id = file[`grid-oib:${prefix}ZoneId`];
      if (id) names[id] = file[`grid-oib:${prefix}ZoneName`];
    }
    const mailId = file["grid-oib:inboundMailZoneId"];
    if (mailId && !names[mailId]) names[mailId] = file["grid-oib:inboundMailDomain"].split(".").slice(-2).join(".");
  }
  return names;
}

export function captureResources(stackName: "dev" | "test" = "test"): Rendered[] {
  const resources: Rendered[] = [];
  const zones = zoneNames();
  const operators = (["dev", "prod"] as const)
    .map((stack) => stackFileConfig(stack)["grid-oib:inboundMailOperatorAddress"])
    .filter((email): email is string => Boolean(email));
  pulumi.runtime.setMocks(
    {
      newResource: (args: pulumi.runtime.MockResourceArgs) => {
        resources.push({ type: args.type, name: args.name, inputs: args.inputs });
        return { id: `${args.name}-id`, state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } } };
      },
      call: (args: pulumi.runtime.MockCallArgs) => {
        if (args.token === "cloudflare:index/getZone:getZone") {
          return { id: args.inputs.zoneId, name: zones[args.inputs.zoneId as string], account: { id: "account-1", name: "Office" } };
        }
        if (args.token === "cloudflare:index/getDnsRecords:getDnsRecords") {
          return { results: [{ name: args.inputs.name?.exact ?? "", content: "route1.mx.cloudflare.net", type: "MX" }] };
        }
        if (args.token === "cloudflare:index/getEmailRoutingAddresses:getEmailRoutingAddresses") {
          return { results: operators.map((email) => ({ email, verified: "2026-11-05T00:00:00Z" })) };
        }
        return {};
      },
    },
    "grid-oib",
    stackName,
    false,
  );
  return resources;
}

export async function renderProgram(load: () => Promise<Record<string, unknown>>): Promise<void> {
  const stack = await load();
  await Promise.all(
    Object.values(stack)
      .filter((v): v is pulumi.Output<unknown> => pulumi.Output.isInstance(v))
      .map((output) => new Promise((resolve) => output.apply(resolve))),
  );
  await (pulumi.runtime as unknown as { waitForRPCs(): Promise<void> }).waitForRPCs();
}

/** A Job named for the content it runs (migrations, backfills) keeps one path as that content changes. */
const CONTENT_KEYED_JOB = /-[0-9a-f]{10}$/;
const resourceId = (r: Rendered): string =>
  `${r.type.split(":").slice(1).join(":")}/${r.type === "kubernetes:batch/v1:Job" ? r.name.replace(CONTENT_KEYED_JOB, "") : r.name}`;

export type ResourceBlock = { requests?: Record<string, unknown>; limits?: Record<string, unknown> };

export function resourceBlocks(resources: Rendered[]): Record<string, ResourceBlock> {
  const found: Record<string, ResourceBlock> = {};
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${(v as { name?: string })?.name ?? i}]`));
    if (value === null || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    if (obj.requests && typeof obj.requests === "object" && "cpu" in (obj.requests as object)) {
      found[path] = obj as ResourceBlock;
    }
    for (const [key, child] of Object.entries(obj)) walk(child, `${path}.${key}`);
  };
  for (const r of resources) walk(r.inputs, resourceId(r));
  return found;
}

export function cpuScalingTargets(resources: Rendered[]): Record<string, unknown> {
  const found: Record<string, unknown> = {};
  for (const r of resources) {
    const spec = (r.inputs.spec ?? {}) as Record<string, any>;
    const id = resourceId(r);
    for (const m of spec.metrics ?? []) {
      if (m?.resource?.name === "cpu") found[`${id}.metrics[cpu]`] = m.resource.target;
    }
    for (const t of spec.triggers ?? []) {
      if (t?.type === "cpu") found[`${id}.triggers[cpu]`] = t.metadata;
    }
  }
  return found;
}

export function cpuRequestRender(resources: Rendered[]): { resources: Record<string, ResourceBlock>; cpuScalingTargets: Record<string, unknown> } {
  return { resources: resourceBlocks(resources), cpuScalingTargets: cpuScalingTargets(resources) };
}

export type PodRequest = {
  pod: string;
  kind: "steady" | "daemon" | "transient";
  replicas: number;
  maxReplicas: number;
  surges: boolean;
  apart: boolean;
  millicores: number;
  mebibytes: number;
  group?: string;
};

const REPLICA_KEYS = ["replicas", "replicaCount", "instances"];
const TRANSIENT = /^batch\/v1:(Job|CronJob)\//;
const DAEMON = /^apps\/v1:DaemonSet\//;
const REPLACED_IN_PLACE = /^(apps\/v1:StatefulSet|postgresql\.cnpg\.io\/v1:Cluster|rabbitmq\.com\/v1beta1:RabbitmqCluster)\//;

type Size = { millicores: number; mebibytes: number };
type Scaling = { min: number; max: number };

function groupOf(obj: Record<string, any>): string | undefined {
  const selected = (obj.nodeSelector ?? obj.affinity?.nodeSelector)?.[NODE_GROUP_LABEL];
  if (typeof selected === "string") return selected;
  const terms = obj.affinity?.nodeAffinity?.requiredDuringSchedulingIgnoredDuringExecution?.nodeSelectorTerms ?? [];
  return terms.flatMap((t: any) => t.matchExpressions ?? []).find((e: any) => e.key === NODE_GROUP_LABEL)?.values?.[0];
}

function keptApart(obj: Record<string, any>): boolean {
  return (
    obj.affinity?.podAntiAffinityType === "required" ||
    obj.affinity?.podAntiAffinity?.requiredDuringSchedulingIgnoredDuringExecution !== undefined ||
    (obj.topologySpreadConstraints ?? []).some((c: any) => c.whenUnsatisfiable === "DoNotSchedule")
  );
}

export function podRequests(resources: Rendered[]): PodRequest[] {
  const scaling: Record<string, Scaling> = {};
  for (const r of resources) {
    const spec = (r.inputs.spec ?? {}) as Record<string, any>;
    const target = spec.scaleTargetRef?.name;
    const min = spec.minReplicas ?? spec.minReplicaCount;
    const max = spec.maxReplicas ?? spec.maxReplicaCount;
    if (typeof target === "string" && typeof min === "number") scaling[target] = { min, max: max ?? min };
  }
  const pods = new Map<string, { replicas: number; scaling?: Scaling; group?: string; apart: boolean; containers: Size; init: Size }>();
  const walk = (value: unknown, path: string, replicas: number | undefined, scaled: Scaling | undefined, group: string | undefined, apart: boolean, init: boolean): void => {
    if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${(v as { name?: string })?.name ?? i}]`, replicas, scaled, group, apart, init));
    if (value === null || typeof value !== "object") return;
    const obj = value as Record<string, any>;
    for (const key of REPLICA_KEYS) if (typeof obj[key] === "number") replicas = obj[key];
    group = groupOf(obj) ?? group;
    apart ||= keptApart(obj);
    if (obj.requests && typeof obj.requests === "object" && typeof obj.requests.cpu === "string") {
      const pod = path.replace(/\.(initContainers|containers)\[[^\]]*\]\.resources$/, "").replace(/\.resources$/, "");
      const entry = pods.get(pod) ?? { replicas: 1, apart, containers: { millicores: 0, mebibytes: 0 }, init: { millicores: 0, mebibytes: 0 } };
      const millicores = cpuMillicores(obj.requests.cpu);
      const mebibytes = obj.requests.memory === undefined ? 0 : quantityBytes(obj.requests.memory) / 1024 ** 2;
      if (init) {
        entry.init = { millicores: Math.max(entry.init.millicores, millicores), mebibytes: Math.max(entry.init.mebibytes, mebibytes) };
      } else {
        entry.containers = { millicores: entry.containers.millicores + millicores, mebibytes: entry.containers.mebibytes + mebibytes };
      }
      entry.replicas = replicas ?? entry.replicas;
      entry.scaling = scaled;
      entry.group = group ?? entry.group;
      pods.set(pod, entry);
    }
    for (const [key, child] of Object.entries(obj)) walk(child, `${path}.${key}`, replicas, scaled, group, apart, init || key === "initContainers");
  };
  for (const r of resources) {
    const name = (r.inputs.metadata as { name?: string } | undefined)?.name ?? r.name;
    walk(r.inputs, resourceId(r), undefined, scaling[name], undefined, false, false);
  }
  return [...pods.entries()].map(([pod, { replicas, scaling: scaled, group, apart, containers, init }]) => ({
    pod,
    kind: TRANSIENT.test(pod) ? "transient" : DAEMON.test(pod) ? "daemon" : "steady",
    replicas: scaled?.min ?? replicas,
    maxReplicas: scaled?.max ?? replicas,
    surges: !REPLACED_IN_PLACE.test(pod),
    apart,
    millicores: Math.max(containers.millicores, init.millicores),
    mebibytes: Math.max(containers.mebibytes, init.mebibytes),
    group,
  }));
}

export const pathKey = (path: string): string => createHash("sha256").update(path).digest("hex").slice(0, 16);

export function keyedByPathHash<T>(entries: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(entries).map(([path, value]) => [pathKey(path), value]));
}

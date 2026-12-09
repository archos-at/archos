import type * as k8s from "@pulumi/kubernetes";
import { DeployConfig } from "../config";
import { GOTENBERG, LANGFUSE, PORT, QDRANT, SEAWEED } from "../constants";
import { CNPG_INSTANCE_LABEL } from "../data/cnpg";
import { CLUSTER_NAME } from "../data/postgres";
import { PUBLIC_SOURCE_FETCHER } from "./public-source-fetcher";
import { API_TIER } from "./tier-names";

type Peer = k8s.types.input.networking.v1.NetworkPolicyPeer;
type Protocol = "TCP" | "UDP";

export const IN_CLUSTER = "in-cluster";

export interface FilesDestination {
  what: string;
  register: readonly string[];
  env: readonly string[];
  to: readonly Peer[];
  ports: readonly { port: number; protocols: readonly Protocol[] }[];
  deployed: (cfg: DeployConfig) => boolean;
}

const pod = (name: string): Peer => ({ podSelector: { matchLabels: { "app.kubernetes.io/name": name } } });
const tcp = (...ports: number[]) => ports.map((port) => ({ port, protocols: ["TCP"] as const }));
const always = () => true;

export const PUBLIC_ADDRESSES: readonly Peer[] = [
  { ipBlock: { cidr: "0.0.0.0/0", except: [...PUBLIC_SOURCE_FETCHER.privateV4] } },
  { ipBlock: { cidr: "::/0", except: [...PUBLIC_SOURCE_FETCHER.privateV6] } },
];

export const FILES_DNS: FilesDestination = {
  what: "the cluster's DNS",
  register: [],
  env: [],
  to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } } }],
  ports: [{ port: 53, protocols: ["UDP", "TCP"] }],
  deployed: always,
};

export const FILES_EGRESS: readonly FilesDestination[] = [
  FILES_DNS,
  {
    what: "its database",
    register: [IN_CLUSTER],
    env: ["FILES_DATABASE_URL"],
    to: [{ podSelector: { matchLabels: { [CNPG_INSTANCE_LABEL]: CLUSTER_NAME } } }],
    ports: tcp(PORT.postgres),
    deployed: always,
  },
  { what: "the object store", register: [IN_CLUSTER], env: ["FILES_S3_ENDPOINT"], to: [pod(SEAWEED.filer)], ports: tcp(PORT.seaweedS3), deployed: always },
  {
    what: "the vector store",
    register: [IN_CLUSTER],
    env: ["QDRANT_URL", "QDRANT_GRPC_URL"],
    to: [pod(QDRANT.name)],
    ports: tcp(PORT.qdrantHttp, PORT.qdrantGrpc),
    deployed: always,
  },
  { what: "the cache", register: [IN_CLUSTER], env: ["REDIS_URL"], to: [pod("dragonfly")], ports: tcp(PORT.redis), deployed: always },
  {
    what: "the web app's internal routes",
    register: [IN_CLUSTER],
    env: ["FRONTEND_INTERNAL_URL", "FILES_CHANGES_URL"],
    to: [pod("frontend")],
    ports: tcp(PORT.frontend),
    deployed: always,
  },
  {
    what: "the agent host, which converts drawings and hears what reading learned",
    register: [IN_CLUSTER],
    env: ["BACKEND_URL", "FILES_AGENT_CHANGES_URL"],
    to: [pod(API_TIER)],
    ports: tcp(PORT.backend),
    deployed: always,
  },
  {
    what: "the office document converter",
    register: [IN_CLUSTER],
    env: ["GOTENBERG_URL"],
    to: [pod(GOTENBERG.name)],
    ports: tcp(PORT.gotenberg),
    deployed: (cfg) => cfg.gotenberg.enabled,
  },
  {
    what: "the trace store",
    register: [IN_CLUSTER],
    env: ["LANGFUSE_HOST"],
    to: [pod(LANGFUSE.web)],
    ports: tcp(PORT.langfuseWeb),
    deployed: (cfg) => cfg.langfuse.enabled,
  },
  {
    what: "the model providers: the platform's and an office's own",
    register: ["openrouter", "byok-endpoint"],
    env: ["EMBED_BASE_URL", "VLM_BASE_URL"],
    to: PUBLIC_ADDRESSES,
    ports: tcp(443),
    deployed: always,
  },
];

export function filesEgress(cfg: DeployConfig): FilesDestination[] {
  return FILES_EGRESS.filter((destination) => destination.deployed(cfg));
}

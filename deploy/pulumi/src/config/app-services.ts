import * as pulumi from "@pulumi/pulumi";
import { bool, num } from "../config/readers";
import { derivedScalerPassword } from "./postgres";
import { type SigningKeyPair, derivedEd25519Key, ed25519KeyPair } from "./signing-keys";

// The provider answers 402 to every caller of a key once its in-flight requests could exceed the balance (2026-11-02).
export type ModelWorkload = "chat" | "research" | "ingest";

export const OPENROUTER_KEY_CONFIG: Record<ModelWorkload, string> = {
  chat: "openrouterChatKey",
  research: "openrouterResearchKey",
  ingest: "openrouterIngestKey",
};

export interface LlmConfig {
  openrouterKeys: Record<ModelWorkload, pulumi.Output<string>>;
  openrouterManagementKey?: pulumi.Output<string>;
  openrouterWorkspaceId: string;
  officeModelKeysFor: string;
  tavilyApiKey: pulumi.Output<string>;
  embedModel: string;
  embedBaseUrl: string;
  vlmModel: string;
  vlmBaseUrl: string;
}

export interface AuthConfig {
  requireAuth: boolean;
  workosClientId: string;
  workosAuthkitDomain: string;
  workosApiKey: pulumi.Output<string>;
  workosCookiePassword: pulumi.Output<string>;
  platformOwnerEmails: string;
  platformOrgExternalId: string;
  disableSelfServeOrgs: boolean;
  rolloutsShown: string;
  auditLogsEnabled: boolean;
  byokSecretBackend: string;
  byokLocalKek: pulumi.Output<string>;
  allowAgentOrgMemory: boolean;
  knowledgeSingleOperator: boolean;
  knowledgeCarry: boolean;
}

export interface InternalConfig {
  apiToken: pulumi.Output<string>;
  adminToken: pulumi.Output<string>;
  corpusExportToken: pulumi.Output<string>;
  jobPayloadKek: pulumi.Output<string>;
  filesCallerKeys: SigningKeyPair;
  filesGrantToken: pulumi.Output<string>;
  filesCallbackToken: pulumi.Output<string>;
}

export interface WebPushConfig {
  publicKey: string;
  privateKey: pulumi.Output<string>;
  subject: string;
}

/** Address of the signed release of the program for an office’s own file server; empty while none is out. */
export interface FileServerConfig {
  releaseUrl: string;
}

export interface ReleaseSourceConfig {
  token?: pulumi.Output<string>;
}

/** Where the installers of the CAD add-on can be downloaded; empty means the workspace offers none. */
export interface CadInstallersConfig {
  windowsUrl: string;
  macosUrl: string;
  releaseUrl: string;
}

export interface SkillsConfig {
  minIntervalMinutes: number;
}

function openrouterKeys(cfg: pulumi.Config): Record<ModelWorkload, pulumi.Output<string>> {
  const shared = cfg.requireSecret("openrouterApiKey");
  const own = (workload: ModelWorkload) => cfg.getSecret(OPENROUTER_KEY_CONFIG[workload]) ?? shared;
  return { chat: own("chat"), research: own("research"), ingest: own("ingest") };
}

function officeModelKeys(cfg: pulumi.Config): Pick<LlmConfig, "openrouterManagementKey" | "openrouterWorkspaceId" | "officeModelKeysFor"> {
  const openrouterManagementKey = cfg.getSecret("openrouterManagementKey");
  const officeModelKeysFor = cfg.get("officeModelKeysFor") ?? "";
  if (officeModelKeysFor && !openrouterManagementKey) {
    throw new Error("grid-oib:officeModelKeysFor names offices, but grid-oib:openrouterManagementKey, which creates and limits their keys, is not set");
  }
  return { openrouterManagementKey, openrouterWorkspaceId: cfg.get("openrouterWorkspaceId") ?? "", officeModelKeysFor };
}

export function loadAppServices(
  cfg: pulumi.Config,
): { llm: LlmConfig; auth: AuthConfig; internal: InternalConfig; webPush: WebPushConfig; cadInstallers: CadInstallersConfig; fileServer: FileServerConfig; releaseSource: ReleaseSourceConfig; skills: SkillsConfig } {
  const jobPayloadKek = cfg.getSecret("jobPayloadKek");
  const allowPlaintextJobPayloads = bool(cfg, "allowPlaintextJobPayloads", false);
  if (jobPayloadKek === undefined && !allowPlaintextJobPayloads) {
    throw new Error(
      "The DB-claimed research queue persists job payloads (which carry the user auth token) in Postgres, " +
        "so they must be encrypted at rest. Set a 32-byte base64 KEK:\n" +
        "  pulumi config set --secret grid-oib:jobPayloadKek $(openssl rand -base64 32)\n" +
        "To deliberately run with PLAINTEXT payloads (dev/single-node only), set:\n" +
        "  pulumi config set grid-oib:allowPlaintextJobPayloads true",
    );
  }
  const workosClientId = cfg.get("workosClientId") ?? "";
  const workosApiKey = cfg.getSecret("workosApiKey");
  return {
    llm: {
      openrouterKeys: openrouterKeys(cfg),
      ...officeModelKeys(cfg),
      tavilyApiKey: cfg.requireSecret("tavilyApiKey"),
      embedModel: cfg.get("embedModel") ?? "openai/text-embedding-3-large",
      embedBaseUrl: cfg.get("embedBaseUrl") ?? "https://openrouter.ai/api/v1",
      vlmModel: cfg.get("vlmModel") ?? "openai/gpt-6-luna",
      vlmBaseUrl: cfg.get("vlmBaseUrl") ?? "https://openrouter.ai/api/v1",
    },
    auth: {
      requireAuth: bool(cfg, "requireAuth", true),
      workosClientId,
      workosAuthkitDomain: cfg.get("workosAuthkitDomain") ?? "",
      workosApiKey: workosApiKey ?? pulumi.output(""),
      workosCookiePassword: cfg.getSecret("workosCookiePassword") ?? pulumi.output(""),
      platformOwnerEmails: cfg.get("platformOwnerEmails") ?? "",
      platformOrgExternalId: cfg.get("platformOrgExternalId") ?? "grid-platform",
      disableSelfServeOrgs: bool(cfg, "disableSelfServeOrgs", false),
      rolloutsShown: cfg.get("rolloutsShown") ?? "",
      auditLogsEnabled: bool(cfg, "auditLogsEnabled", false),
      byokSecretBackend: cfg.get("byokSecretBackend") ?? "",
      byokLocalKek: cfg.getSecret("byokLocalKek") ?? pulumi.output(""),
      allowAgentOrgMemory: bool(cfg, "allowAgentOrgMemory", false),
      knowledgeSingleOperator: bool(cfg, "knowledgeSingleOperator", false),
      knowledgeCarry: bool(cfg, "knowledgeCarry", false),
    },
    internal: {
      apiToken: cfg.requireSecret("gridInternalApiToken"),
      adminToken: cfg.requireSecret("gridAdminToken"),
      corpusExportToken: cfg.getSecret("gridCorpusExportToken") ?? pulumi.output(""),
      jobPayloadKek: jobPayloadKek ?? pulumi.output(""),
      filesCallerKeys: ed25519KeyPair(
        cfg.getSecret("filesSigningKey") ?? derivedEd25519Key(cfg.requireSecret("pgAppPassword"), "files-caller"),
        cfg.getSecret("filesAcceptedSigningKey"),
      ),
      filesGrantToken: cfg.getSecret("filesGrantToken") ?? derivedScalerPassword(cfg.requireSecret("pgAppPassword"), "files-grant"),
      filesCallbackToken: cfg.getSecret("filesCallbackToken") ?? derivedScalerPassword(cfg.requireSecret("pgAppPassword"), "files-callback"),
    },
    webPush: {
      publicKey: cfg.get("webPushVapidPublicKey") ?? "",
      privateKey: cfg.getSecret("webPushVapidPrivateKey") ?? pulumi.output(""),
      subject: cfg.get("webPushSubject") ?? "",
    },
    cadInstallers: {
      windowsUrl: cfg.get("cadInstallerWindowsUrl") ?? "",
      macosUrl: cfg.get("cadInstallerMacosUrl") ?? "",
      releaseUrl: cfg.get("cadReleaseUrl") ?? "",
    },
    fileServer: { releaseUrl: cfg.get("fileServerReleaseUrl") ?? "" },
    releaseSource: { token: cfg.getSecret("releaseSourceToken") },
    skills: {
      minIntervalMinutes: num(cfg, "skillMinIntervalMinutes", 15),
    },
  };
}

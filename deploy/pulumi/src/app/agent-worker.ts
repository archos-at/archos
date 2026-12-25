import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from '../config'
import { withLangfuseKeysChecksum } from "../platform/langfuse";
import { AppSecrets, AppWiring, workerEnv } from "./config";
import { installQueueWorker } from "./queue-worker";

export const WORKFLOW = "research-run";

export function installAgentWorker(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): ReturnType<typeof installQueueWorker> {
  return installQueueWorker(w, cfg, secrets, dependsOn, {
    name: "agent-worker",
    workflow: WORKFLOW,
    tier: cfg.agentWorker,
    replicas: Math.max(1, cfg.agentWorker.minReplicas),
    env: workerEnv(w),
    checksum: withLangfuseKeysChecksum(cfg, secrets.checksum),
    livenessFile: "/tmp/research-worker.alive",
    staleAfterSeconds: 180,
    adoptHpa: "agent-worker",
  });
}

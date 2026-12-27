import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from '../config'
import { AppSecrets, AppWiring, folderCardsWorkerEnv } from "./config";
import { installQueueWorker } from "./queue-worker";

export const WORKFLOW = "folder-cards-build";
const LIVENESS_FILE = "/tmp/folder-cards-worker.alive";

export function installFolderCardsWorker(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): ReturnType<typeof installQueueWorker> {
  return installQueueWorker(w, cfg, secrets, dependsOn, {
    name: "folder-cards-worker",
    workflow: WORKFLOW,
    tier: cfg.folderCardsWorker,
    replicas: cfg.folderCardsWorker.minReplicas,
    env: folderCardsWorkerEnv(w, LIVENESS_FILE),
    checksum: secrets.checksum,
    livenessFile: LIVENESS_FILE,
    staleAfterSeconds: 120,
  });
}

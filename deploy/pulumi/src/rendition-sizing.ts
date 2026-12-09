import type { FilesConfig } from "./config/files";
import { FILES_CONVERTING_AT_ONCE } from "./config/files";
import type { GotenbergConfig } from "./config/workers";

export const GOTENBERG_SLOTS_PER_REPLICA = 2;

export function renditionCeiling(cfg: { files: Pick<FilesConfig, "replicas"> }): number {
  return cfg.files.replicas * FILES_CONVERTING_AT_ONCE;
}

export function gotenbergCapacity(cfg: { gotenberg: Pick<GotenbergConfig, "replicas"> }): number {
  return cfg.gotenberg.replicas * GOTENBERG_SLOTS_PER_REPLICA;
}

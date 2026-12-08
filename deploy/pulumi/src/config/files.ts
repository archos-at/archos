import type * as pulumi from "@pulumi/pulumi";
import type { ImagesConfig } from "./images";
import { positiveInt } from "./readers";

export const FILES_DB_CONNECTIONS = 5;
export const FILES_CONVERTING_AT_ONCE = 2;

export interface FilesConfig {
  image: string;
  replicas: number;
  atOnce: number;
}

export function filesImage(images: ImagesConfig, override: string | undefined): string {
  return override ?? `${images.registry}/files:${images.tag}`;
}

export function loadFiles(cfg: pulumi.Config, images: ImagesConfig): FilesConfig {
  return {
    image: filesImage(images, cfg.get("filesImage")),
    replicas: positiveInt(cfg, "filesReplicas", 2),
    atOnce: positiveInt(cfg, "filesAtOnce", 8),
  };
}

export function filesLearnedPushes(files: FilesConfig): number {
  return files.replicas + 1;
}

export function filesPgConnections(files: FilesConfig): number {
  return (files.replicas + 1) * FILES_DB_CONNECTIONS;
}

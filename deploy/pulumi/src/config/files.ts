import type * as pulumi from "@pulumi/pulumi";
import type { ImagesConfig } from "./images";
import { bool, positiveInt } from "./readers";

export const FILES_SPARE_CONNECTIONS = 4;

export interface FilesConfig {
  enabled: boolean;
  image: string;
  replicas: number;
  atOnce: number;
}

export function filesImage(images: ImagesConfig, override: string | undefined): string {
  return override ?? `${images.registry}/files:${images.tag}`;
}

export function loadFiles(cfg: pulumi.Config, images: ImagesConfig): FilesConfig {
  return {
    enabled: bool(cfg, "filesEnabled", false),
    image: filesImage(images, cfg.get("filesImage")),
    replicas: positiveInt(cfg, "filesReplicas", 2),
    atOnce: positiveInt(cfg, "filesAtOnce", 8),
  };
}

export function filesLearnedPushes(files: FilesConfig): number {
  return files.enabled ? files.replicas + 1 : 0;
}

export function filesPgConnections(files: FilesConfig): number {
  return files.enabled ? (files.replicas + 1) * (files.atOnce + FILES_SPARE_CONNECTIONS) : 0;
}

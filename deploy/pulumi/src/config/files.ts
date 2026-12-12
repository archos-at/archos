import type * as pulumi from "@pulumi/pulumi";
import type { ImagesConfig } from "./images";
import { positiveInt, wholeNumber } from "./readers";

export const FILES_CONVERTING_AT_ONCE = 2;
export const FILES_BULK_CONVERTING_AT_ONCE = 1;
export const FILES_CONNECTIONS_BESIDE_CONVERSIONS = 3;
export const FILES_REPLICAS_SO_ONE_SERVES_WHILE_ANOTHER_DRAINS = 2;

export interface FilesConfig {
  image: string;
  replicas: number;
  atOnce: number;
  bulkMaxReplicas: number;
}

export function filesImage(images: ImagesConfig, override: string | undefined): string {
  return override ?? `${images.registry}/files:${images.tag}`;
}

export function loadFiles(cfg: pulumi.Config, images: ImagesConfig): FilesConfig {
  return {
    image: filesImage(images, cfg.get("filesImage")),
    replicas: positiveInt(cfg, "filesReplicas", FILES_REPLICAS_SO_ONE_SERVES_WHILE_ANOTHER_DRAINS),
    atOnce: positiveInt(cfg, "filesAtOnce", 8),
    bulkMaxReplicas: wholeNumber(cfg, "filesBulkMaxReplicas", 0),
  };
}

export function filesBulkPool(files: Pick<FilesConfig, "bulkMaxReplicas">): boolean {
  return files.bulkMaxReplicas > 0;
}

export function filesLearnedPushes(files: FilesConfig): number {
  return files.replicas + 1;
}

export function filesDbConnections(convertingAtOnce: number = FILES_CONVERTING_AT_ONCE): number {
  return convertingAtOnce + FILES_CONNECTIONS_BESIDE_CONVERSIONS;
}

export function filesPgConnections(files: FilesConfig): number {
  return (files.replicas + 1) * filesDbConnections();
}

export function filesBulkPgConnections(files: FilesConfig): number {
  return filesBulkPool(files) ? (files.bulkMaxReplicas + 1) * filesDbConnections(FILES_BULK_CONVERTING_AT_ONCE) : 0;
}

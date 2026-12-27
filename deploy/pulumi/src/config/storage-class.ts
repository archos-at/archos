import * as pulumi from "@pulumi/pulumi";

export const RETIRED_STORAGE_CLASSES = ["single-replica"] as const;

export function storageClass(cfg: pulumi.Config, key: string, fallbackKey?: string): string {
  const name = (fallbackKey ? (cfg.get(key) ?? cfg.require(fallbackKey)) : cfg.require(key)).trim();
  if ((RETIRED_STORAGE_CLASSES as readonly string[]).includes(name)) {
    throw new Error(
      `grid-oib:${cfg.get(key) !== undefined || !fallbackKey ? key : fallbackKey} is "${name}", a StorageClass IPAX no ` +
        "longer offers (2026-12): a new volume on it never binds. Set premium (3 copies) or standard (2).",
    );
  }
  return name;
}

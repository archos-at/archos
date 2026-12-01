import * as pulumi from "@pulumi/pulumi";

export function backendImage(c: { images: ImagesConfig }): string {
  return c.images.backend ?? `${c.images.registry}/grid-oib-backend:${c.images.tag}`;
}

export function frontendImage(c: { images: ImagesConfig }): string {
  return c.images.frontend ?? `${c.images.registry}/grid-oib-frontend:${c.images.tag}`;
}

export function webImage(c: { images: ImagesConfig }): string {
  return c.images.web ?? `${c.images.registry}/grid-oib-web:${c.images.tag}`;
}

export function appPullPolicy(c: { images: ImagesConfig }, image: string): string {
  return c.images.pullPolicyOverride ?? pullPolicyFor(image);
}

export function pullPolicyFor(image: string): string {
  if (image.includes("@sha256:")) return "IfNotPresent"; // digest-pinned = immutable
  const tag = image.split("/").pop()?.split(":")[1];
  return tag === undefined || tag === "latest" ? "Always" : "IfNotPresent";
}

export interface ImagesConfig {
  registry: string;
  tag: string;
  backend?: string;
  frontend?: string;
  web?: string;
  pullPolicyOverride?: string;
  pullCredentials?: { username: string; password: pulumi.Output<string> };
  /** The commit each service's image was built at, when its ref is a digest. */
  commits: Record<string, string>;
  /** Git tree of the migrations the frontend image carries; keys the migrate Job. */
  migrationsRevision?: string;
  /** Git tree of apps/workspace/backfills; keys the backfill Jobs. */
  backfillsRevision?: string;
  /** `after`: app rollouts skip Pulumi's await and the deploy job waits for them. */
  rolloutAwait: RolloutAwait;
}

export const ROLLOUT_AWAIT = ["pulumi", "after"] as const;
export type RolloutAwait = (typeof ROLLOUT_AWAIT)[number];

const REVISION = /^[0-9a-f]{40}$/;

function revision(cfg: pulumi.Config, key: string): string | undefined {
  const value = cfg.get(key);
  if (value === undefined || value === "") return undefined;
  if (!REVISION.test(value)) throw new Error(`grid-oib:${key} must be a 40-hex git tree id, got "${value}"`);
  return value;
}

function imageCommits(cfg: pulumi.Config): Record<string, string> {
  const raw = cfg.getObject<Record<string, unknown>>("imageCommits") ?? {};
  for (const [service, commit] of Object.entries(raw)) {
    if (typeof commit !== "string" || !REVISION.test(commit)) {
      throw new Error(`grid-oib:imageCommits.${service} must be a 40-hex commit, got ${JSON.stringify(commit)}`);
    }
  }
  return raw as Record<string, string>;
}

function rolloutAwait(cfg: pulumi.Config): RolloutAwait {
  const value = cfg.get("rolloutAwait") ?? "pulumi";
  if (!(ROLLOUT_AWAIT as readonly string[]).includes(value)) {
    throw new Error(`grid-oib:rolloutAwait must be one of ${ROLLOUT_AWAIT.join(", ")}, got "${value}"`);
  }
  return value as RolloutAwait;
}

export function loadImages(cfg: pulumi.Config): ImagesConfig {
  const imageTag = cfg.get("imageTag") ?? "latest";
  const registryUsername = cfg.get("registryUsername");
  const registryPassword = cfg.getSecret("registryPassword");
  if ((registryUsername === undefined) !== (registryPassword === undefined)) {
    throw new Error(
      "grid-oib:registryUsername and grid-oib:registryPassword must be set together (or neither).",
    );
  }
  return {
    registry: cfg.get("imageRegistry") ?? "ghcr.io/archos-at",
    tag: imageTag,
    backend: cfg.get("backendImage"),
    frontend: cfg.get("frontendImage"),
    web: cfg.get("webImage"),
    pullPolicyOverride: cfg.get("imagePullPolicy"),
    pullCredentials:
      registryUsername && registryPassword
        ? { username: registryUsername, password: registryPassword }
        : undefined,
    commits: imageCommits(cfg),
    migrationsRevision: revision(cfg, "migrationsRevision"),
    backfillsRevision: revision(cfg, "backfillsRevision"),
    rolloutAwait: rolloutAwait(cfg),
  };
}

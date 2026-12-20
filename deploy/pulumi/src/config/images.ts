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
}

const COMMIT = /^[0-9a-f]{40}$/;

function imageCommits(cfg: pulumi.Config): Record<string, string> {
  const raw = cfg.getObject<Record<string, unknown>>("imageCommits") ?? {};
  for (const [service, commit] of Object.entries(raw)) {
    if (typeof commit !== "string" || !COMMIT.test(commit)) {
      throw new Error(`grid-oib:imageCommits.${service} must be a 40-hex commit, got ${JSON.stringify(commit)}`);
    }
  }
  return raw as Record<string, string>;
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
  };
}

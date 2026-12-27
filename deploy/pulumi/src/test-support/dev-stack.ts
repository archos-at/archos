import * as pulumi from "@pulumi/pulumi";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { LEGACY_PROJECT } from "../names";
import { SIGNING_KEYS } from "./app-zone-config";
import { baseStackConfig } from "./stack-config";

const PROGRAM_ROOT = join(__dirname, "..", "..");

export function devStackConfig(): Record<string, string> {
  const file = load(readFileSync(join(PROGRAM_ROOT, "Pulumi.dev.yaml"), "utf8")) as { config: Record<string, unknown> };
  return { ...baseStackConfig(), ...Object.fromEntries(
    Object.entries(file.config).map(([key, value]) => [
      key,
      value && typeof value === "object" && "secure" in value
        ? "placeholder-secret-value"
        : typeof value === "string"
          ? value
          : JSON.stringify(value),
    ]),
  ),
    [`${LEGACY_PROJECT}:registryPassword`]: "placeholder-secret-value",
    [`${LEGACY_PROJECT}:otelOidcClientSecret`]: "placeholder-secret-value",
    [`${LEGACY_PROJECT}:cloudflareApiToken`]: "placeholder-secret-value",
    [`${LEGACY_PROJECT}:openrouterManagementKey`]: "placeholder-secret-value",
    [`${LEGACY_PROJECT}:ciRunnersGithubAppPrivateKey`]: "placeholder-secret-value",
    [`${LEGACY_PROJECT}:inboundMailSigningKeys`]: SIGNING_KEYS,
  };
}

export async function planDevStack(overrides: Record<string, string> = {}): Promise<void> {
  pulumi.runtime.setAllConfig({ ...devStackConfig(), ...overrides });
  await import("../../index").catch((error: Error) => {
    if (!/is missing|required/i.test(error.message)) throw error;
    throw new Error(
      `${error.message}\nIf the dev stack's ESC environment holds that key, give it a placeholder in devStackConfig (src/test-support/dev-stack.ts).`,
    );
  });
  await new Promise((r) => setTimeout(r, 200));
}

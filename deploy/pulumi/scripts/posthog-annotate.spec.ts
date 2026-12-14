import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(__dirname, "posthog-annotate.sh");
const ROOT = mkdtempSync(join(tmpdir(), "posthog-annotate-"));
const BIN = join(ROOT, "bin");
const CALLS = join(ROOT, "curl-calls");
const SHA = "0123456789abcdef0123456789abcdef01234567";

beforeAll(() => {
  mkdirSync(BIN, { recursive: true });
  const bin = join(BIN, "curl");
  writeFileSync(
    bin,
    [
      "#!/usr/bin/env bash",
      '[ -z "${STUB_CURL_FAIL:-}" ] || { echo "HTTP 401" >&2; exit 22; }',
      `printf '%s\\n' "$*" >> "${CALLS}"`,
    ].join("\n") + "\n",
    { mode: 0o755 },
  );
  chmodSync(bin, 0o755);
});

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

function run(args: string[], env: Record<string, string> = {}) {
  rmSync(CALLS, { force: true });
  const result = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ""}`,
      POSTHOG_API_KEY: "phx_secret",
      POSTHOG_PROJECT_ID: "269895",
      ...env,
    },
  });
  const calls = existsSync(CALLS) ? readFileSync(CALLS, "utf8").trim().split("\n") : [];
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls };
}

describe("posthog-annotate.sh", () => {
  it("sends nothing and succeeds without a key", () => {
    const r = run(["dev", `sha-${SHA}`], { POSTHOG_API_KEY: "" });
    expect(r.status).toBe(0);
    expect(r.calls).toEqual([]);
    expect(r.stdout).toContain("skipping");
  });

  it("sends the key as a Bearer header only", () => {
    const call = run(["prod", SHA]).calls[0];
    expect(call).toContain("Authorization: Bearer phx_secret");
    expect(call.replace("Authorization: Bearer phx_secret", "")).not.toContain("phx_secret");
  });

  it.each([
    ["an env that needs JSON escaping", ['de"v', SHA]],
    ["a ref that needs JSON escaping", ["dev", 'x","scope":"organization']],
    ["an empty ref", ["dev", "sha-"]],
  ])("refuses %s", (_name, args) => {
    const r = run(args);
    expect(r.status).not.toBe(0);
    expect(r.calls).toEqual([]);
  });

  it("refuses a project id that is not a number", () => {
    const r = run(["dev", SHA], { POSTHOG_PROJECT_ID: "1/../2" });
    expect(r.status).not.toBe(0);
    expect(r.calls).toEqual([]);
  });
});

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = __dirname;
const ROOT = mkdtempSync(join(tmpdir(), "resolve-image-refs-"));
const REPO = join(ROOT, "repo");
const BIN = join(ROOT, "bin");

const C: Record<string, string> = {};

const GIT_ENV = {
  ...process.env,
  HOME: ROOT,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
};

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: REPO, env: GIT_ENV, encoding: "utf8" }).trim();
}

function commit(name: string): void {
  git("commit", "--allow-empty", "-q", "-m", name);
  C[name] = git("rev-parse", "HEAD");
}

function stub(name: string, body: string): void {
  const path = join(BIN, name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

beforeAll(() => {
  execFileSync("mkdir", ["-p", REPO, BIN]);
  git("init", "-q", "-b", "develop");
  commit("c1");
  commit("c2");
  git("checkout", "-q", "-b", "side");
  commit("side");
  git("checkout", "-q", "develop");
  commit("c3");
  git("merge", "-q", "--no-ff", "-m", "m4", "side");
  C.m4 = git("rev-parse", "HEAD");
  commit("c5");

  stub(
    "pulumi",
    [
      'if [ "$1 $2 $3" = "config get cmsEnabled" ]; then [ -n "${STUB_CMS_ENABLED:-}" ] || exit 1; printf \'%s\' "$STUB_CMS_ENABLED"; exit 0; fi',
      'if [ "$1 $2 $3" = "config get browserRendererEnabled" ]; then [ -n "${STUB_BROWSER_RENDERER_ENABLED:-}" ] || exit 1; printf \'%s\' "$STUB_BROWSER_RENDERER_ENABLED"; exit 0; fi',
      'if [ "$1 $2 $3" = "config get codeRunnerEnabled" ]; then [ -n "${STUB_CODE_RUNNER_ENABLED:-}" ] || exit 1; printf \'%s\' "$STUB_CODE_RUNNER_ENABLED"; exit 0; fi',
      '[ "$1 $2" = "stack output" ] || exit 64',
      '[ -z "${STUB_PULUMI_FAIL:-}" ] || exit 1',
      'out="${STUB_OUTPUTS:-}"; [ -n "$out" ] || out="{}"',
      "printf '%s' \"$out\"",
    ].join("\n"),
  );
  stub(
    "find-published-tag",
    [
      '[ -z "${STUB_REGISTRY_DOWN:-}" ] || exit 2',
      'service="$2"; shift 2',
      'for tag in "$@"; do',
      '  if printf \'%s\\n\' "${STUB_PUBLISHED:-}" | grep -qxF "$service $tag"; then echo "$tag"; exit 0; fi',
      "done",
      "exit 1",
    ].join("\n"),
  );
  stub(
    "image-digest",
    [
      '[ -z "${STUB_DIGEST_DOWN:-}" ] || exit 2',
      'digest="$(printf \'%s\\n\' "${STUB_DIGESTS:-}" | awk -v k="$2:$3" \'$1 == k { print $2 }\')"',
      '[ -n "$digest" ] || exit 1',
      'echo "$digest"',
    ].join("\n"),
  );
  stub(
    "curl",
    [
      'url=""; for a in "$@"; do case "$a" in https://*) url="$a" ;; esac; done',
      'case "$url" in',
      '  *"/token?"*) echo \'{"token":"t"}\' ;;',
      '  *"/manifests/"*)',
      '    key="${url#https://ghcr.io/v2/}"; key="${key/\\/manifests\\//:}"',
      '    code="$(printf \'%s\\n\' "${STUB_CURL_CODES:-}" | awk -v k="$key" \'$1 == k { print $2 }\')"',
      '    printf \'%s\' "${code:-404}" ;;',
      "esac",
    ].join("\n"),
  );
});

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

type Run = { status: number | null; stdout: string; stderr: string };

function run(script: string, env: Record<string, string>, args: string[] = []): Run {
  const result = spawnSync("bash", [join(SCRIPTS, script), ...args], {
    cwd: REPO,
    encoding: "utf8",
    env: {
      ...GIT_ENV,
      PATH: `${BIN}:${process.env.PATH ?? ""}`,
      GITHUB_REPOSITORY_OWNER: "archos-at",
      GITHUB_REPOSITORY: "archos-at/archos",
      GITHUB_ACTOR: "ci",
      GH_TOKEN: "token",
      FIND_PUBLISHED_TAG: join(BIN, "find-published-tag"),
      IMAGE_DIGEST: join(BIN, "image-digest"),
      RUN_ID: "",
      EXPLICIT_TAG: "",
      ...env,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const repository = (service: string) => (["cms", "code-runner", "browser-renderer"].includes(service) ? service : `grid-oib-${service}`);

const ref = (service: string, commitName: string) =>
  `ghcr.io/archos-at/${repository(service)}:sha-${C[commitName]}`;

const publishedAt = (...commitNames: string[]) =>
  commitNames
    .flatMap((n) => ["backend", "frontend", "web", "cms", "code-runner", "browser-renderer"].map((s) => `${s} sha-${C[n]}`))
    .join("\n");

const deployed = (refs: Record<string, string>) => JSON.stringify({ deployedImages: refs });

function resolve(env: Record<string, string>): Run {
  return run("resolve-image-refs.sh", { DEPLOY_SHA: C.c5, ...env });
}

function pinned(out: Run): Record<string, string> {
  return Object.fromEntries(
    out.stdout
      .trim()
      .split("\n")
      .map((line) => line.split("=", 2) as [string, string]),
  );
}

describe("resolve-image-refs.sh", () => {
  it("picks the deploy commit's own image when the registry has it", () => {
    const out = resolve({ STUB_PUBLISHED: publishedAt("c3", "c5") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out)).toEqual({
      BACKEND_IMAGE_REF: ref("backend", "c5"),
      FRONTEND_IMAGE_REF: ref("frontend", "c5"),
      WEB_IMAGE_REF: ref("web", "c5"),
      CMS_IMAGE_REF: ref("cms", "c5"),
      CODE_RUNNER_IMAGE_REF: ref("code-runner", "c5"),
      BROWSER_RENDERER_IMAGE_REF: ref("browser-renderer", "c5"),
    });
  });

  it("walks past a commit whose publish failed to the newest tagged one", () => {
    const out = resolve({ STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).BACKEND_IMAGE_REF).toBe(ref("backend", "c3"));
  });

  it("walks develop's first-parent line only, never a merged branch's commits", () => {
    const out = resolve({ STUB_PUBLISHED: [publishedAt("c2"), `backend sha-${C.side}`].join("\n") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).BACKEND_IMAGE_REF).toBe(ref("backend", "c2"));
  });

  it("pins every service to the deploy commit when a green CI run triggered it, without asking the registry", () => {
    const out = resolve({ RUN_ID: "123", STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out)).toEqual({
      BACKEND_IMAGE_REF: ref("backend", "c5"),
      FRONTEND_IMAGE_REF: ref("frontend", "c5"),
      WEB_IMAGE_REF: ref("web", "c5"),
      CMS_IMAGE_REF: ref("cms", "c5"),
      CODE_RUNNER_IMAGE_REF: ref("code-runner", "c5"),
      BROWSER_RENDERER_IMAGE_REF: ref("browser-renderer", "c5"),
    });
  });

  it("keeps the deployed ref of a service whose new tag names the same image, so it does not roll", () => {
    const same = `sha256:${"a".repeat(64)}`;
    const out = resolve({
      RUN_ID: "123",
      STUB_OUTPUTS: deployed({
        backend: ref("backend", "c3"),
        frontend: ref("frontend", "c3"),
        web: ref("web", "c3"),
        cms: ref("cms", "c3"),
      }),
      STUB_DIGESTS: [
        `${repository("web")}:sha-${C.c3} ${same}`,
        `${repository("web")}:sha-${C.c5} ${same}`,
        `cms:sha-${C.c3} ${same}`,
        `cms:sha-${C.c5} ${same}`,
        `${repository("backend")}:sha-${C.c3} ${same}`,
        `${repository("backend")}:sha-${C.c5} sha256:${"b".repeat(64)}`,
      ].join("\n"),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out)).toMatchObject({
      BACKEND_IMAGE_REF: ref("backend", "c5"),
      FRONTEND_IMAGE_REF: ref("frontend", "c5"),
      WEB_IMAGE_REF: ref("web", "c3"),
      CMS_IMAGE_REF: ref("cms", "c3"),
    });
    expect(out.stderr).toContain(`web: ${ref("web", "c5")} is the image already deployed (${same}); keeping ${ref("web", "c3")}`);
  });

  it("never keeps a deployed ref whose tag can move, such as latest", () => {
    const same = `sha256:${"a".repeat(64)}`;
    const latest = `ghcr.io/archos-at/${repository("web")}:latest`;
    const out = resolve({
      RUN_ID: "123",
      STUB_OUTPUTS: deployed({ backend: ref("backend", "c3"), frontend: ref("frontend", "c3"), web: latest }),
      STUB_DIGESTS: [`${repository("web")}:latest ${same}`, `${repository("web")}:sha-${C.c5} ${same}`].join("\n"),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).WEB_IMAGE_REF).toBe(ref("web", "c5"));
  });

  it("moves to the new tag when the digest lookup fails, never guessing the bytes are equal", () => {
    const out = resolve({
      RUN_ID: "123",
      STUB_DIGEST_DOWN: "1",
      STUB_OUTPUTS: deployed({ backend: ref("backend", "c3"), frontend: ref("frontend", "c3"), web: ref("web", "c3") }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).WEB_IMAGE_REF).toBe(ref("web", "c5"));
  });

  it("refuses to move a service to a commit older than the one deployed", () => {
    const out = resolve({
      STUB_PUBLISHED: [publishedAt("c3"), `frontend sha-${C.c5}`, `web sha-${C.c5}`].join("\n"),
      STUB_OUTPUTS: deployed({
        backend: ref("backend", "c5"),
        frontend: ref("frontend", "c3"),
        web: ref("web", "c3"),
      }),
    });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("::error::backend: refusing to downgrade");
    expect(out.stderr).toContain(ref("backend", "c5"));
    expect(out.stderr).toContain(ref("backend", "c3"));
    expect(out.stderr).toContain(`frontend: ${ref("frontend", "c3")} -> ${ref("frontend", "c5")}`);
  });

  it("lets an operator's explicit rollback go backwards, with a warning", () => {
    const tag = `sha-${C.c2}`;
    const out = resolve({
      EXPLICIT_TAG: tag,
      STUB_OUTPUTS: deployed({
        backend: ref("backend", "c5"),
        frontend: ref("frontend", "c5"),
        web: ref("web", "c5"),
      }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).BACKEND_IMAGE_REF).toBe(ref("backend", "c2"));
    expect(out.stderr).toContain("::warning::backend: operator rollback");
  });

  it("allows, with a warning, when the deployed ref is not a sha tag", () => {
    const out = resolve({
      STUB_PUBLISHED: publishedAt("c3"),
      STUB_OUTPUTS: deployed({
        backend: "ghcr.io/archos-at/grid-oib-backend:latest",
        frontend: "ghcr.io/archos-at/grid-oib-frontend:latest",
        web: "ghcr.io/archos-at/grid-oib-web:latest",
      }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stderr).toContain("::warning::backend: deployed ref 'ghcr.io/archos-at/grid-oib-backend:latest'");
    expect(out.stderr).toContain(`backend: ghcr.io/archos-at/grid-oib-backend:latest -> ${ref("backend", "c3")}`);
  });

  it("allows, with a warning, before the stack has ever recorded its images", () => {
    const out = resolve({ STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stderr).toContain(`backend: unknown -> ${ref("backend", "c3")}`);
    expect(out.stderr).toContain("::warning::backend:");
  });

  it("allows, with a warning, a deployed commit this checkout does not have", () => {
    const stranger = "ab".repeat(20);
    const out = resolve({
      STUB_PUBLISHED: publishedAt("c3"),
      STUB_OUTPUTS: deployed({
        backend: `ghcr.io/archos-at/grid-oib-backend:sha-${stranger}`,
        frontend: ref("frontend", "c3"),
        web: ref("web", "c3"),
      }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stderr).toContain(`::warning::backend: the deployed commit ${stranger} is not in this checkout`);
  });

  it("fails rather than guess when the registry cannot answer", () => {
    const out = resolve({ STUB_REGISTRY_DOWN: "1", STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("refusing to guess an older image");
  });

  it("fails when the deployed images cannot be read at all", () => {
    const out = resolve({ STUB_PULUMI_FAIL: "1", STUB_PUBLISHED: publishedAt("c5") });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("could not read the stack outputs");
  });

  it("keeps the deployed ref when no image is found in the walk", () => {
    const keep = ref("backend", "c1");
    const out = resolve({
      RESOLVE_DEPTH: "2",
      STUB_PUBLISHED: publishedAt("c1"),
      STUB_OUTPUTS: deployed({ backend: keep, frontend: ref("frontend", "c1"), web: ref("web", "c1"), cms: ref("cms", "c1") }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).BACKEND_IMAGE_REF).toBe(keep);
    expect(out.stderr).toContain("::warning::backend: no image in the last 2 develop commits");
  });

  it("looks the CMS up in its own repository, `cms`, not under the prefixed names", () => {
    const out = resolve({ STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CMS_IMAGE_REF).toBe("ghcr.io/archos-at/cms:sha-" + C.c3);
  });

  it("keeps the running CMS when an operator rolls back to a tag from before the CMS had an image", () => {
    const tag = `sha-${C.c2}`;
    const out = resolve({
      EXPLICIT_TAG: tag,
      STUB_PUBLISHED: ["backend", "frontend", "web"].map((s) => `${s} ${tag}`).join("\n"),
      STUB_OUTPUTS: deployed({
        backend: ref("backend", "c5"),
        frontend: ref("frontend", "c5"),
        web: ref("web", "c5"),
        cms: ref("cms", "c5"),
      }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).BACKEND_IMAGE_REF).toBe(ref("backend", "c2"));
    expect(pinned(out).CMS_IMAGE_REF).toBe(ref("cms", "c5"));
    expect(out.stderr).toContain(`::warning::cms: ${tag} has no CMS image`);
  });

  it("leaves the CMS unpinned, with a warning, on a rollback before any CMS ran while it is off", () => {
    const tag = `sha-${C.c2}`;
    const out = resolve({ EXPLICIT_TAG: tag, STUB_OUTPUTS: deployed({ backend: ref("backend", "c5") }) });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CMS_IMAGE_REF).toBe("");
    expect(out.stderr).toContain("::warning::cms: " + tag + " has no CMS image and none is deployed; the CMS is off");
  });

  it("fails that rollback when the CMS is on, rather than deploy it with an image GHCR never had", () => {
    const tag = `sha-${C.c2}`;
    const out = resolve({ EXPLICIT_TAG: tag, STUB_CMS_ENABLED: "true", STUB_OUTPUTS: deployed({ backend: ref("backend", "c5") }) });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("::error::cms: " + tag + " has no CMS image and none is deployed. Set cmsImage");
  });

  it("rolls the CMS back too when the tag has a CMS image", () => {
    const tag = `sha-${C.c3}`;
    const out = resolve({
      EXPLICIT_TAG: tag,
      STUB_PUBLISHED: publishedAt("c3"),
      STUB_OUTPUTS: deployed({ backend: ref("backend", "c5"), frontend: ref("frontend", "c5"), web: ref("web", "c5"), cms: ref("cms", "c5") }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CMS_IMAGE_REF).toBe(ref("cms", "c3"));
  });
});

describe("resolve-image-refs.sh, the code runner", () => {
  const older = () => ["backend", "frontend", "web", "cms"].map((s) => `${s} sha-${C.c2}`).join("\n");

  it("looks the code runner up in its own repository and prints CODE_RUNNER_IMAGE_REF", () => {
    const out = resolve({ STUB_PUBLISHED: publishedAt("c3") });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CODE_RUNNER_IMAGE_REF).toBe("ghcr.io/archos-at/code-runner:sha-" + C.c3);
  });

  it("keeps the running code runner when a rollback tag has no code-runner image", () => {
    const out = resolve({
      EXPLICIT_TAG: `sha-${C.c2}`,
      STUB_PUBLISHED: older(),
      STUB_OUTPUTS: deployed({ backend: ref("backend", "c5"), "code-runner": ref("code-runner", "c5") }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CODE_RUNNER_IMAGE_REF).toBe(ref("code-runner", "c5"));
    expect(out.stderr).toContain(`::warning::code-runner: sha-${C.c2} has no code-runner image`);
  });

  it("leaves the code runner unpinned while it is off and no commit in the walk has its image", () => {
    const out = resolve({ STUB_PUBLISHED: older() });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CODE_RUNNER_IMAGE_REF).toBe("");
    expect(out.stderr).toContain("::warning::code-runner: no image in the last 200 develop commits and none is deployed; it is off");
  });

  it("fails that walk when the code runner is on, rather than deploy it with no image", () => {
    const out = resolve({ STUB_PUBLISHED: older(), STUB_CODE_RUNNER_ENABLED: "true" });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("::error::code-runner: no image in the last 200 develop commits and no deployed ref to keep.");
  });

  it("fails a rollback with the code runner on and no image to keep, naming codeRunnerImage", () => {
    const out = resolve({
      EXPLICIT_TAG: `sha-${C.c2}`,
      STUB_PUBLISHED: older(),
      STUB_CODE_RUNNER_ENABLED: "true",
      STUB_OUTPUTS: deployed({ backend: ref("backend", "c5") }),
    });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("Set codeRunnerImage to a published code-runner image (ghcr.io/archos-at/code-runner:sha-<commit>)");
  });
});

describe("find-published-tag.sh", () => {
  const find = (codes: string, ...tags: string[]) =>
    run("find-published-tag.sh", { STUB_CURL_CODES: codes }, ["archos-at", "backend", ...tags]);

  it("prints the first tag GHCR answers 200 for, stepping over 404s", () => {
    const out = find("archos-at/grid-oib-backend:sha-b 200\narchos-at/grid-oib-backend:sha-c 200", "sha-a", "sha-b", "sha-c");
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout.trim()).toBe("sha-b");
  });

  it("exits 1 when every tag is a 404", () => {
    expect(find("", "sha-a", "sha-b").status).toBe(1);
  });

  it("exits 2 on any other status, so a registry error never reads as 'not built'", () => {
    const out = find("archos-at/grid-oib-backend:sha-a 503", "sha-a", "sha-b");
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("HTTP 503");
  });
});

describe("verify-image-tag.sh", () => {
  const all = (tag: string, code: string) =>
    ["backend", "frontend", "web"].map((s) => `archos-at/grid-oib-${s}:${tag} ${code}`).join("\n");

  it("passes when all three images carry the tag", () => {
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: all("sha-a", "200") }, ["archos-at", "sha-a"]);
    expect(out.status, out.stdout + out.stderr).toBe(0);
  });

  it("fails when one image lacks it", () => {
    const codes = all("sha-a", "200").replace("grid-oib-web:sha-a 200", "grid-oib-web:sha-a 404");
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: codes }, ["archos-at", "sha-a"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("not published for grid-oib-web");
  });

  it("checks the CMS image as well when the stack runs the CMS", () => {
    const withCms = `${all("sha-a", "200")}\narchos-at/cms:sha-a 200`;
    expect(run("verify-image-tag.sh", { STUB_CURL_CODES: withCms, CMS_ENABLED: "true" }, ["archos-at", "sha-a"]).status).toBe(0);
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: all("sha-a", "200"), CMS_ENABLED: "true" }, ["archos-at", "sha-a"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("not published for cms");
    expect(run("verify-image-tag.sh", { STUB_CURL_CODES: all("sha-a", "200") }, ["archos-at", "sha-a"]).status).toBe(0);
  });

  it("checks the code-runner image as well when the stack runs the code runner", () => {
    const withRunner = `${all("sha-a", "200")}\narchos-at/code-runner:sha-a 200`;
    const env = { CODE_RUNNER_ENABLED: "true" };
    expect(run("verify-image-tag.sh", { STUB_CURL_CODES: withRunner, ...env }, ["archos-at", "sha-a"]).status).toBe(0);
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: all("sha-a", "200"), ...env }, ["archos-at", "sha-a"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("not published for code-runner");
  });
});

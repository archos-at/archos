import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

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
      '  if printf \'%s\\n\' "${STUB_PUBLISHED:-}" | grep -qxF "$service $tag"; then',
      '    [ -n "${WITH_DIGEST:-}" ] || { echo "$tag"; exit 0; }',
      '    d="$(printf \'%s\\n\' "${STUB_DIGESTS:-}" | awk -v k="$service $tag" \'$1 " " $2 == k { print $3 }\')"',
      '    echo "$tag ${d:-sha256:$(printf %s "$service $tag" | sha256sum | cut -c1-64)}"; exit 0',
      "  fi",
      "done",
      "exit 1",
    ].join("\n"),
  );
  stub(
    "curl",
    [
      'url=""; headers=""; prev=""; for a in "$@"; do case "$a" in https://*) url="$a" ;; esac; [ "$prev" != "-D" ] || headers="$a"; prev="$a"; done',
      '[ -z "$headers" ] || printf "HTTP/2 200\\r\\ndocker-content-digest: sha256:%064d\\r\\n\\r\\n" 7 >"$headers"',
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
  const result = spawnSync("bash", [isAbsolute(script) ? script : join(SCRIPTS, script), ...args], {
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
      RUN_ID: "",
      EXPLICIT_TAG: "",
      ...env,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const repository = (service: string) => (["cms", "code-runner", "browser-renderer", "files", "gotenberg"].includes(service) ? service : `grid-oib-${service}`);

const ref = (service: string, commitName: string) =>
  `ghcr.io/archos-at/${repository(service)}:sha-${C[commitName]}`;

const publishedAt = (...commitNames: string[]) =>
  commitNames
    .flatMap((n) => ["backend", "frontend", "web", "cms", "code-runner", "browser-renderer", "files", "gotenberg"].map((s) => `${s} sha-${C[n]}`))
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
      FILES_IMAGE_REF: ref("files", "c5"),
      GOTENBERG_IMAGE_REF: ref("gotenberg", "c5"),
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
      FILES_IMAGE_REF: ref("files", "c5"),
      GOTENBERG_IMAGE_REF: ref("gotenberg", "c5"),
    });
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
      STUB_OUTPUTS: deployed({ backend: keep, frontend: ref("frontend", "c1"), web: ref("web", "c1"), cms: ref("cms", "c1"), files: ref("files", "c1"), gotenberg: ref("gotenberg", "c1") }),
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

describe("resolve-image-refs.sh with PIN_DIGESTS=1", () => {
  const SERVICES = ["backend", "frontend", "web", "cms", "code-runner", "browser-renderer", "files", "gotenberg"];
  const digest = (service: string, commitName: string) => {
    return `sha256:${execFileSync("sha256sum", { input: `${service} sha-${C[commitName]}`, encoding: "utf8" }).slice(0, 64)}`;
  };
  const at = (service: string, d: string) => `ghcr.io/archos-at/${repository(service)}@${d}`;
  const pin = (env: Record<string, string>) => resolve({ PIN_DIGESTS: "1", RUN_ID: "123", STUB_PUBLISHED: publishedAt("c5"), ...env });

  it("pins each service to its image's digest and names the commit it was built at", () => {
    const out = pin({});
    expect(out.status, out.stderr).toBe(0);
    const env = pinned(out);
    for (const service of SERVICES) {
      const v = service.toUpperCase().replace(/-/g, "_");
      expect(env[`${v}_IMAGE_REF`]).toBe(at(service, digest(service, "c5")));
      expect(env[`${v}_IMAGE_COMMIT`]).toBe(C.c5);
    }
    expect(JSON.parse(env.IMAGE_COMMITS)).toEqual(Object.fromEntries(SERVICES.map((s) => [s, C.c5])));
  });

  it("leaves an unchanged image exactly as deployed, with the commit it was built at", () => {
    const same = "sha256:" + "a".repeat(64);
    const out = pin({
      STUB_DIGESTS: `cms sha-${C.c5} ${same}`,
      STUB_OUTPUTS: JSON.stringify({ deployedImages: { cms: at("cms", same) }, deployedCommits: { cms: C.c2 } }),
    });
    expect(out.status, out.stderr).toBe(0);
    expect(pinned(out).CMS_IMAGE_REF).toBe(at("cms", same));
    expect(pinned(out).CMS_IMAGE_COMMIT).toBe(C.c2);
    expect(pinned(out).BACKEND_IMAGE_COMMIT).toBe(C.c5);
    expect(out.stderr).toContain(`cms: unchanged at ${at("cms", same)}`);
  });

  it("still refuses a downgrade when the deployed ref is a digest, reading the commit from deployedCommits", () => {
    const out = resolve({
      PIN_DIGESTS: "1",
      STUB_PUBLISHED: publishedAt("c3"),
      STUB_OUTPUTS: JSON.stringify({
        deployedImages: { backend: at("backend", "sha256:" + "b".repeat(64)) },
        deployedCommits: { backend: C.c5 },
      }),
    });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("::error::backend: refusing to downgrade");
  });

  it("fails rather than pin a tag whose digest the registry did not name", () => {
    const out = pin({ STUB_REGISTRY_DOWN: "1" });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("could not read the digest");
  });
});

describe("resolve-image-refs.sh, the code runner", () => {
  const older = () => ["backend", "frontend", "web", "cms", "files", "gotenberg"].map((s) => `${s} sha-${C.c2}`).join("\n");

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

  it("prints the tag and the digest GHCR serves for it with WITH_DIGEST=1", () => {
    const out = run("find-published-tag.sh", { STUB_CURL_CODES: `archos-at/${repository("backend")}:sha-a 200`, WITH_DIGEST: "1" }, [
      "archos-at",
      "backend",
      "sha-a",
    ]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout.trim()).toBe(`sha-a sha256:${"7".padStart(64, "0")}`);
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
    [
      ...["backend", "frontend", "web"].map((s) => `archos-at/grid-oib-${s}:${tag} ${code}`),
      `archos-at/files:${tag} ${code}`,
      `archos-at/gotenberg:${tag} ${code}`,
    ].join("\n");

  it("passes when all five images carry the tag", () => {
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

  it("always checks the files image: the web app and the agent cannot run without the file service", () => {
    const withoutFiles = all("sha-a", "200").split("\n").filter((line) => !line.includes("/files:")).join("\n");
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: withoutFiles }, ["archos-at", "sha-a"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("not published for files");
  });

  it("always checks the converter image: the default stack runs it, and every Office preview goes through it", () => {
    const withoutConverter = all("sha-a", "200").split("\n").filter((line) => !line.includes("/gotenberg:")).join("\n");
    const out = run("verify-image-tag.sh", { STUB_CURL_CODES: withoutConverter }, ["archos-at", "sha-a"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("not published for gotenberg");
  });
});

// A copy of the resolver with a public key beside it, and a signature check that refuses what STUB_UNSIGNED names.
describe("resolve-image-refs.sh with a public key", () => {
  const SIGNED = join(ROOT, "signed");

  beforeAll(() => {
    mkdirSync(join(SIGNED, "scripts"), { recursive: true });
    copyFileSync(join(SCRIPTS, "resolve-image-refs.sh"), join(SIGNED, "scripts", "resolve-image-refs.sh"));
    writeFileSync(join(SIGNED, "cosign.pub"), "key\n");
    const signature = join(SIGNED, "scripts", "image-signature.sh");
    writeFileSync(
      signature,
      '#!/usr/bin/env bash\necho "signature $*"\n[ -z "${STUB_UNSIGNED:-}" ] || [[ "$*" != *$STUB_UNSIGNED* ]]\n',
    );
    chmodSync(signature, 0o755);
  });

  const signed = (env: Record<string, string>) =>
    run(join(SIGNED, "scripts", "resolve-image-refs.sh"), { DEPLOY_SHA: C.c5, RUN_ID: "1", PIN_DIGESTS: "1", ...env });
  const calls = (out: Run) =>
    out.stderr.split("\n").filter((line) => line.startsWith("signature ")).map((line) => line.slice("signature ".length));

  it("verifies every image's digest for the commit it deploys", () => {
    const out = signed({ STUB_PUBLISHED: publishedAt("c5") });
    expect(out.status, out.stderr).toBe(0);
    expect(calls(out)).toHaveLength(8);
    for (const call of calls(out)) expect(call).toMatch(new RegExp(`^verify \\S+@sha256:[0-9a-f]{64} \\S+ commit:${C.c5}$`));
    expect(calls(out).map((call) => call.split(" ")[1])).toEqual(
      Object.entries(pinned(out)).filter(([key]) => key.endsWith("_REF")).map(([, value]) => value),
    );
  });

  it("refuses the deploy when one image carries no signature", () => {
    const out = signed({ STUB_PUBLISHED: publishedAt("c5"), STUB_UNSIGNED: "code-runner" });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("carries no develop signature");
  });

  it("refuses a tag that is not a commit's, which no signature covers", () => {
    const out = signed({ RUN_ID: "", EXPLICIT_TAG: "latest", STUB_PUBLISHED: "cms latest\ncode-runner latest\nbrowser-renderer latest" });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain("not a sha-<40 hex> tag");
  });

  it("refuses to keep a running image nothing signed", () => {
    const kept = `ghcr.io/archos-at/cms@sha256:${"e".repeat(64)}`;
    const env = {
      RUN_ID: "",
      EXPLICIT_TAG: `sha-${C.c3}`,
      STUB_PUBLISHED: publishedAt("c3").split("\n").filter((line) => !line.startsWith("cms ")).join("\n"),
      STUB_OUTPUTS: JSON.stringify({ deployedImages: { cms: kept }, deployedCommits: { cms: C.c2 } }),
    };
    const out = signed(env);
    expect(out.status, out.stderr).toBe(0);
    expect(calls(out)).toContain(`verify ${kept} cms commit:${C.c2}`);
    expect(signed({ ...env, STUB_UNSIGNED: "cms" }).status).toBe(1);
  });

  it("refuses to run without pinning digests, since a tag can move after it is verified", () => {
    const out = signed({ PIN_DIGESTS: "", STUB_PUBLISHED: publishedAt("c5") });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("set PIN_DIGESTS=1");
  });
});

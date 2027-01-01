import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const guard = join(__dirname, "release-job-guard.sh");
const stubs = mkdtempSync(join(tmpdir(), "job-guard-"));
afterAll(() => rmSync(stubs, { recursive: true, force: true }));

function stubbedSleep(name: string, body: string): string {
  const dir = mkdtempSync(join(stubs, name));
  writeFileSync(join(dir, "sleep"), `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, "sleep"), 0o755);
  return dir;
}

const instant = stubbedSleep("instant", "exit 0");
const signalled = stubbedSleep("signalled", "kill -TERM $PPID; kill -INT $PPID; kill -HUP $PPID");

const ref = (name: string) => ({
  GITHUB_REF: name,
  GITHUB_WORKFLOW_REF: `archos-at/archos/.github/workflows/deploy.yml@${name}`,
});
const push = { GITHUB_REPOSITORY: "archos-at/archos", GITHUB_EVENT_NAME: "push", ...ref("refs/heads/develop") };

// The outer shell stands for Runner.Worker, which runs the hook as its child and runs every later step.
function run(env: Record<string, string>, path = instant) {
  const worker = spawnSync("bash", ["-c", 'bash -e "$1"; echo the worker lived on', "worker", guard], {
    env: { PATH: `${path}:/usr/bin:/bin`, ...env },
    encoding: "utf8",
  });
  return { killed: worker.signal === "SIGKILL", output: worker.stdout };
}

describe("the release runners' job guard", () => {
  it.each([
    ["a push to develop", push],
    ["a push to prod", { ...push, ...ref("refs/heads/prod") }],
    ["a schedule", { ...push, GITHUB_EVENT_NAME: "schedule" }],
    ["a deploy after CI", { ...push, GITHUB_EVENT_NAME: "workflow_run" }],
    ["a dispatch", { ...push, GITHUB_EVENT_NAME: "workflow_dispatch" }],
  ])("lets %s run", (_, env) => {
    expect(run(env)).toEqual({ killed: false, output: expect.stringContaining("the worker lived on") });
  });

  it.each([
    ["a pull request", { ...push, GITHUB_EVENT_NAME: "pull_request", ...ref("refs/pull/7/merge") }],
    ["pull_request_target", { ...push, GITHUB_EVENT_NAME: "pull_request_target" }],
    ["a merge queue", { ...push, GITHUB_EVENT_NAME: "merge_group" }],
    ["a comment", { ...push, GITHUB_EVENT_NAME: "issue_comment" }],
    ["another repository", { ...push, GITHUB_REPOSITORY: "archos-at/downloads" }],
    ["a fork", { ...push, GITHUB_REPOSITORY: "someone/fork" }],
    ["a feature branch", { ...push, ...ref("refs/heads/feat/x") }],
    ["a branch that starts like develop", { ...push, ...ref("refs/heads/developer") }],
    ["a branch that ends like develop", { ...push, ...ref("refs/heads/x@refs/heads/develop") }],
    ["a release branch, which anyone can push", { ...push, ...ref("refs/heads/release/2027.1") }],
    [
      "a release branch's workflow",
      { ...push, GITHUB_WORKFLOW_REF: ref("refs/heads/release/2027.1").GITHUB_WORKFLOW_REF },
    ],
    ["a tag", { ...push, ...ref("refs/tags/v1") }],
    ["a workflow of a feature branch", { ...push, GITHUB_WORKFLOW_REF: ref("refs/heads/feat/x").GITHUB_WORKFLOW_REF }],
    ["another repository's workflow", { ...push, GITHUB_WORKFLOW_REF: "a/b/.github/workflows/x.yml@refs/heads/develop" }],
    ["a file outside the workflows", { ...push, GITHUB_WORKFLOW_REF: "archos-at/archos/x.yml@refs/heads/develop" }],
    ["no repository", { ...push, GITHUB_REPOSITORY: "" }],
    ["no ref", { ...push, GITHUB_REF: "" }],
    ["no event", { ...push, GITHUB_EVENT_NAME: "" }],
    ["no workflow", { ...push, GITHUB_WORKFLOW_REF: "" }],
    ["nothing at all", {}],
  ])("ends the worker on %s", (_, env) => {
    const result = run(env);
    expect(result.killed).toBe(true);
    expect(result.output).toContain("takes only trusted runs");
    expect(result.output).not.toContain("the worker lived on");
  });

  it("ends the worker even when the runner signals the hook to stop", () => {
    expect(run({}, signalled).killed).toBe(true);
  });
});

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { explain } from "./explain-failure.mjs";

const URN = "urn:pulumi:prod::workspace::kubernetes";

describe("explain-failure", () => {
  it.each([
    [
      `error: unable to replace resource "${URN}:apps/v1:StatefulSet::seaweedfs" as part of replacing "${URN}:core/v1:Secret::seaweedfs-s3-config" as it is currently marked for protection`,
      "StatefulSet seaweedfs holds data and would be replaced because Secret seaweedfs-s3-config changes",
    ],
    [
      `admission webhook "vscaledobject.kb.io" denied the request: the workload 'agent-worker' of type 'apps/v1.Deployment' is already managed by the hpa 'agent-worker'`,
      'adoptHpa: "agent-worker"',
    ],
    [
      `server-side apply field conflict detected. conflict with "kubectl-patch" using keda.sh/v1alpha1: .spec.maxReplicaCount`,
      '"value":"kubectl-patch"',
    ],
    [`GET "https://api.cloudflare.com/client/v4/zones/abc123": 403 Forbidden {"message":"Unauthorized to access requested resource"}`, "check-cloudflare-token.sh"],
    [`error: "hatchet" has no deployed releases`, "delete secret -l owner=helm,name=hatchet"],
    [
      `error: update of resource "${URN}:batch/v1:Job::knowledge-carry-1" failed: jobs.batch "knowledge-carry-1" not found`,
      `pulumi refresh --yes --target '${URN}:batch/v1:Job::knowledge-carry-1'`,
    ],
    [`400 Bad Request {"code":2054,"message":"Destination address is not verified"}`, "inboundMailOperatorAddress"],
    [`object is being deleted: jobs.batch "knowledge-carry-1" already exists`, "still being deleted"],
    [`Policies:\n    ❌ guardrails\n        - [mandatory]  deployment-rollout-gated`, "UPSTREAM_SOAK_EXEMPT"],
  ])("%s", (log, instruction) => {
    const causes = explain(log);
    expect(causes).toHaveLength(1);
    expect(causes[0]).toContain(instruction);
  });

  it("says nothing about a failure it does not know", () => {
    expect(explain("error: preview failed")).toEqual([]);
  });
});

describe("run-explained.sh", () => {
  const run = (script: string) => spawnSync("bash", [join(__dirname, "run-explained.sh"), "bash", "-c", script], { encoding: "utf8" });

  it("keeps the exit code and ends the log with the cause", () => {
    const { status, stdout } = run(`echo '"hatchet" has no deployed releases' >&2; exit 3`);
    expect(status).toBe(3);
    expect(stdout.trim().split("\n").at(-1)).toMatch(/^::error title=What to do::An earlier Hatchet install failed/);
  });

  it("adds nothing to a run that passed", () => {
    expect(run("echo done")).toMatchObject({ status: 0, stdout: "done\n" });
  });
});

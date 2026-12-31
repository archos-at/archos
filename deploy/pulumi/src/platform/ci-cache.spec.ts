import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig, ciRunnersStackConfig } from "../test-support/stack-config";

type Inputs = Record<string, any>;
const RESOURCES: Array<{ type: string; name: string; inputs: Inputs }> = [];

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      RESOURCES.push({ type: args.type, name: args.name, inputs: args.inputs });
      return { id: `${args.name}-id`, state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } } };
    },
    call: () => ({}),
  },
  "grid-oib",
  "test",
  false,
);

const named = (type: string, name: string): Inputs => {
  const found = RESOURCES.find((r) => r.type === type && r.name === name);
  if (!found) throw new Error(`no ${type} named ${name}`);
  return found.inputs;
};

async function install(values: Record<string, string>) {
  pulumi.runtime.setAllConfig({ ...baseStackConfig(), ...ciRunnersStackConfig(), ...values });
  const { loadConfig } = await import("../config");
  const { installCiCache } = await import("./ci-cache");
  const k8s = await import("@pulumi/kubernetes");
  RESOURCES.length = 0;
  const services = installCiCache(loadConfig().ciRunners, new k8s.Provider("test", {}));
  await new Promise((resolve) => setTimeout(resolve, 50));
  return services;
}

const BOTH = { "grid-oib:ciCacheEnabled": "true", "grid-oib:ciCacheImageMirror": "true" };

describe("CI cache", () => {
  it("is off unless asked for", async () => {
    expect(await install({})).toEqual([]);
    expect(RESOURCES.filter((r) => r.type.startsWith("kubernetes:"))).toEqual([]);
  });

  describe("rendered", () => {
    let services: Awaited<ReturnType<typeof install>>;
    beforeAll(async () => {
      services = await install(BOTH);
    });

    it("lets runners reach the cache server and no other pod of the namespace", () => {
      expect(services.flatMap((s) => s.target ?? [])).toEqual([
        { namespace: "ci-cache", podLabels: { "app.kubernetes.io/name": "actions-cache" }, port: 3000 },
      ]);
      const { ingress } = named("kubernetes:networking.k8s.io/v1:NetworkPolicy", "actions-cache-isolation").spec;
      expect(ingress).toEqual([
        {
          from: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "arc-runners" } } }],
          ports: [{ protocol: "TCP", port: 3000 }],
        },
      ]);
    });

    it("leaves the mirror's ingress open, because a policy cannot name the other nodes that pull from it", () => {
      const spec = named("kubernetes:networking.k8s.io/v1:NetworkPolicy", "runner-image-mirror-isolation").spec;
      expect(spec.policyTypes).toEqual(["Egress"]);
    });

    it("keeps both servers away from private addresses", async () => {
      const { CLUSTER_PRIVATE_RANGES } = await import("./ci-runners");
      for (const name of ["actions-cache-isolation", "runner-image-mirror-isolation"]) {
        const { egress } = named("kubernetes:networking.k8s.io/v1:NetworkPolicy", name).spec;
        const open = egress.flatMap((rule: any) => rule.to.filter((to: any) => to.ipBlock).map((to: any) => to.ipBlock));
        expect(open, name).toEqual([{ cidr: "0.0.0.0/0", except: CLUSTER_PRIVATE_RANGES }]);
      }
    });

    it("serves the mirror on the node port the runner image is named with", async () => {
      const { CI_IMAGE_MIRROR_NODE_PORT } = await import("../config/ci-runners");
      const { spec } = named("kubernetes:core/v1:Service", "runner-image-mirror");
      expect(spec.type).toBe("NodePort");
      expect(spec.ports).toEqual([expect.objectContaining({ nodePort: CI_IMAGE_MIRROR_NODE_PORT })]);
    });

    it("runs both under the Restricted Pod Security Standard, pinned by digest, without a token", () => {
      const namespace = named("kubernetes:core/v1:Namespace", "ci-cache-ns");
      expect(namespace.metadata.labels["pod-security.kubernetes.io/enforce"]).toBe("restricted");
      for (const name of ["actions-cache", "runner-image-mirror"]) {
        const { spec } = named("kubernetes:apps/v1:Deployment", name).spec.template;
        expect(spec.automountServiceAccountToken, name).toBe(false);
        expect(spec.securityContext.runAsNonRoot, name).toBe(true);
        expect(spec.containers[0].image, name).toMatch(/@sha256:[a-f0-9]{64}$/);
        expect(spec.containers[0].securityContext.readOnlyRootFilesystem, name).toBe(true);
      }
    });
  });

  describe("what a runner does before it starts", () => {
    const url = "http://cache.test:3000";
    const utf16 = (text: string) => Buffer.from(text, "utf16le");
    const theirs = utf16("ACTIONS_RESULTS_URL");
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "ci-cache-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    async function start(worker: Buffer, serverAnswers: boolean) {
      const { actionsCacheSetup } = await import("./ci-cache");
      const dll = join(dir, "Runner.Worker.dll");
      writeFileSync(dll, worker);
      writeFileSync(join(dir, "curl"), `#!/bin/sh\nexit ${serverAnswers ? 0 : 7}\n`);
      chmodSync(join(dir, "curl"), 0o755);
      const script = `${actionsCacheSetup(url, dll)}\necho "url=\${ACTIONS_RESULTS_URL:-}"`;
      const env = { PATH: `${dir}:${process.env.PATH}` };
      const out = execFileSync("bash", ["-ceu", script], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      return { out: out.trim(), worker: readFileSync(dll) };
    }

    const worker = Buffer.concat([Buffer.from("MZ"), theirs, Buffer.from("end")]);

    it("stops the runner overwriting the address, and points it at the cache", async () => {
      const result = await start(worker, true);
      expect(result.out).toBe(`url=${url}/`);
      expect(result.worker.includes(theirs)).toBe(false);
      expect(result.worker.includes(utf16("ACTIONS_RESULTS_ORL"))).toBe(true);
      expect(result.worker).toHaveLength(worker.length);
    });

    it("leaves the runner on GitHub's cache when the server does not answer", async () => {
      const result = await start(worker, false);
      expect(result.out).toBe("url=");
      expect(result.worker).toEqual(worker);
    });

    it("leaves the runner whole and on GitHub's cache when the patch cannot be written", async () => {
      mkdirSync(join(dir, "Runner.Worker.dll.patched"));
      const result = await start(worker, true);
      expect(result.out).toBe("url=");
      expect(result.worker).toEqual(worker);
    });

    it("leaves the runner on GitHub's cache when a new runner version no longer matches", async () => {
      const changed = Buffer.from("MZ another runner");
      const result = await start(changed, true);
      expect(result.out).toBe("url=");
      expect(result.worker).toEqual(changed);
    });
  });
});

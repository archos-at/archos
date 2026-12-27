import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { Cmd, Copy, DockerfileParser, Env, From, Healthcheck, type Instruction, ModifiableInstruction } from "dockerfile-ast";
import { load } from "js-yaml";
import ts from "typescript";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { baseStackConfig } from "../test-support/stack-config";
import { LEGACY_PROJECT } from "../names";

type Probe = { httpGet: { path: string; port: number } };
type Container = {
  command?: string[];
  ports?: Array<{ containerPort: number }>;
  readinessProbe: Probe;
  livenessProbe: Probe;
};

const repoRoot = join(__dirname, "..", "..", "..", "..");
const WEBSITE = join(repoRoot, "apps", "website");
const WORKSPACE = join(repoRoot, "apps", "workspace");
const CONVERTER = join(repoRoot, "deploy", "gotenberg", "Dockerfile");
const BRAND_FONTS = join(repoRoot, "packages", "document-design", "default", "fonts");

let web: Container;
let carry: Container;
let refresh: Container;
let knowledgeReleasesDir = "";

pulumi.runtime.setMocks(
  {
    newResource: (args: pulumi.runtime.MockResourceArgs) => {
      if (args.type === "kubernetes:apps/v1:Deployment" && args.name === "web") web = args.inputs.spec.template.spec.containers[0];
      if (args.type === "kubernetes:batch/v1:Job" && args.name.startsWith("knowledge-carry-")) {
        carry = args.inputs.spec.template.spec.containers[0];
      }
      if (args.type === "kubernetes:batch/v1:CronJob" && args.name === "address-register-refresh") {
        refresh = args.inputs.spec.jobTemplate.spec.template.spec.containers[0];
      }
      return { id: `${args.name}-id`, state: { ...args.inputs, metadata: args.inputs.metadata ?? { name: args.name } } };
    },
    call: () => ({}),
  },
  LEGACY_PROJECT,
  "test",
  false,
);

function finalStage(dockerfile: string): Instruction[] {
  const instructions = DockerfileParser.parse(readFileSync(dockerfile, "utf8")).getInstructions();
  const froms = instructions.filter((instruction) => instruction instanceof From);
  return instructions.slice(instructions.indexOf(froms[froms.length - 1]));
}

function copiesFromBuilder(stage: Instruction[]): string[] {
  return stage
    .filter(
      (instruction) =>
        instruction.getKeyword() === "COPY" &&
        instruction instanceof ModifiableInstruction &&
        instruction.getFlags().some((flag) => flag.getName() === "from" && flag.getValue() === "builder"),
    )
    .map((instruction) => instruction.getArguments().map((argument) => argument.getValue()).join(" "));
}

function envOf(stage: Instruction[]): Map<string, string | null> {
  return new Map(
    stage
      .filter((instruction): instruction is Env => instruction instanceof Env)
      .flatMap((instruction) => instruction.getProperties())
      .map((property) => [property.getName(), property.getValue()] as const),
  );
}

function bundledNames(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "naming" &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      names.push(node.initializer.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function brandFaceFiles(): string[] {
  const design = JSON.parse(readFileSync(join(BRAND_FONTS, "..", "design.json"), "utf8")) as {
    type: Record<string, { files?: Record<string, string>; licence?: { text: string } }>;
  };
  const files = Object.values(design.type).flatMap((slot) => [
    ...Object.values(slot.files ?? {}),
    ...(slot.licence ? [slot.licence.text] : []),
  ]);
  return [...new Set(files.map((file) => basename(file)))].sort();
}

describe("the images the deploy runs", () => {
  beforeAll(async () => {
    pulumi.runtime.setAllConfig({
      ...baseStackConfig(),
      [`${LEGACY_PROJECT}:observabilityEnabled`]: "false",
      [`${LEGACY_PROJECT}:knowledgeCarry`]: "true",
      [`${LEGACY_PROJECT}:imageTag`]: "sha-" + "a".repeat(40),
    });
    const { loadConfig } = await import("../config");
    const { buildSecrets } = await import("./config");
    const { installWeb } = await import("./web");
    const { installWorkers } = await import("./workers");
    const { runKnowledgeCarry, KNOWLEDGE_RELEASES_DIR } = await import("./knowledge-carry-job");
    knowledgeReleasesDir = KNOWLEDGE_RELEASES_DIR;
    const cfg = loadConfig();
    const provider = new k8s.Provider("test", { kubeconfig: "apiVersion: v1" });
    const wiring = {
      cfg,
      namespace: "grid",
      provider,
      redisUrl: pulumi.output("redis://dragonfly:6379"),
      seaweedInternalEndpoint: pulumi.output("http://seaweedfs:8333"),
      seaweedPublicEndpoint: pulumi.output("https://s3.example.test"),
      qdrantUrl: pulumi.output("http://qdrant.grid.svc.cluster.local:6333"),
      dsn: (opts: { db: string }) => pulumi.output(`postgresql://x/${opts.db}`),
      imagePullSecrets: [],
    };
    const installed = installWeb(cfg, provider, "grid", [], []);
    const secrets = buildSecrets(wiring);
    const job = runKnowledgeCarry(wiring, cfg, secrets, []);
    const refreshJob = installWorkers(wiring, cfg, secrets, []).addressRegisterRefresh!;
    await Promise.all([installed.deployment.id, job.id, refreshJob.id].map((id) => new Promise((done) => id.apply(done))));
  });

  describe("the website image, which the web Deployment starts as it is", () => {
    const runner = finalStage(join(WEBSITE, "Dockerfile"));

    it("starts an entry file of the site that the runner copies from the build", () => {
      expect(web.command).toBeUndefined();
      const cmd = runner.filter((instruction): instruction is Cmd => instruction instanceof Cmd);
      const [node, entry] = cmd[cmd.length - 1].getJSONStrings().map((part) => part.getJSONValue());
      expect(node).toBe("node");
      expect(existsSync(join(WEBSITE, entry))).toBe(true);
      const top = entry.split("/")[0];
      expect(copiesFromBuilder(runner)).toContain(`/app/${top} ./${top}`);
    });

    it("listens on the port the Deployment routes to, and checks its health where the Deployment probes", () => {
      const port = web.ports?.[0]?.containerPort;
      expect(envOf(runner).get("PORT")).toBe(String(port));
      expect(web.readinessProbe.httpGet).toEqual(web.livenessProbe.httpGet);
      expect(web.readinessProbe.httpGet.port).toBe(port);
      const healthcheck = runner.filter((instruction): instruction is Healthcheck => instruction instanceof Healthcheck);
      expect(healthcheck).toHaveLength(1);
      expect(healthcheck[0].getSubcommand()?.getValue()).toBe("CMD");
      expect(healthcheck[0].getArguments().map((argument) => argument.getValue())).toContain(
        `http://localhost:${port}${web.readinessProbe.httpGet.path}`,
      );
    });
  });

  describe("the workspace image, which the knowledge carry and address register Jobs run", () => {
    const runner = finalStage(join(WORKSPACE, "deploy", "Dockerfile"));

    it("builds and copies the bundle each Job starts", () => {
      for (const { command } of [carry, refresh]) {
        const [node, entry] = command ?? [];
        expect(node).toBe("node");
        expect(bundledNames(join(WORKSPACE, "scripts", "build-jobs-bundle.ts"))).toContain(basename(entry));
        expect(copiesFromBuilder(runner)).toContain(`/app/${dirname(entry)} ./${dirname(entry)}`);
      }
    });

    it("copies the knowledge releases the Job carries to where the Job reads them", () => {
      const releases = relative(WORKSPACE, knowledgeReleasesDir);
      expect(existsSync(join(knowledgeReleasesDir, "manifest.json"))).toBe(true);
      expect(copiesFromBuilder(runner)).toContain(`/app/${releases} ./${releases}`);
    });
  });

  describe("the converter image, the stock Gotenberg with the brand default's faces", () => {
    const instructions = DockerfileParser.parse(readFileSync(CONVERTER, "utf8")).getInstructions();

    it("starts from a concrete 8.x LibreOffice-only tag, pinned by digest", () => {
      const froms = instructions.filter((instruction): instruction is From => instruction instanceof From);
      expect(froms).toHaveLength(1);
      expect(froms[0].getImage()).toMatch(/^gotenberg\/gotenberg:8\.\d+\.\d+-libreoffice@sha256:[0-9a-f]{64}$/);
    });

    it("installs every face the brand default names, with its licence, from the one copy in the design system", () => {
      const copies = instructions.filter((instruction): instruction is Copy => instruction instanceof Copy);
      expect(copies).toHaveLength(1);
      const args = copies[0].getArguments().map((argument) => argument.getValue());
      const sources = args.slice(0, -1).sort();
      expect(sources).toEqual(brandFaceFiles());
      expect(sources).toEqual(
        expect.arrayContaining([
          "GeneralSans-Regular.ttf",
          "GeneralSans-Medium.ttf",
          "GeneralSans-Semibold.ttf",
          "GeneralSans-Italic.ttf",
          "SourceCodePro-Regular.ttf",
          "FFL.txt",
          "OFL.txt",
        ]),
      );
      for (const source of sources) expect(existsSync(join(BRAND_FONTS, source)), source).toBe(true);
      expect(args.at(-1)).toMatch(/^\/usr\/(local\/)?share\/fonts\/.+\/$/);
      const runs = instructions.filter((instruction) => instruction.getKeyword() === "RUN");
      expect(runs.some((run) => /\bfc-cache -f\b/.test(run.getArgumentsContent() ?? ""))).toBe(true);
    });

    it("is what Compose builds, from the fonts folder as its context", () => {
      const compose = join(repoRoot, "deploy", "compose");
      const doc = load(readFileSync(join(compose, "docker-compose.yaml"), "utf8")) as {
        services: Record<string, { build: { context: string; dockerfile: string } }>;
      };
      const { build } = doc.services.gotenberg;
      expect(join(compose, build.context)).toBe(BRAND_FONTS);
      expect(join(compose, build.context, build.dockerfile)).toBe(CONVERTER);
    });
  });
});

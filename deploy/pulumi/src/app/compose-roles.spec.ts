import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";

const repoRoot = join(__dirname, "..", "..", "..", "..");
const read = (...parts: string[]) => readFileSync(join(repoRoot, ...parts), "utf8");

type Service = {
  environment?: string[] | Record<string, unknown>;
  depends_on?: Record<string, unknown> | string[];
  profiles?: string[];
  extends?: { service: string };
};
type Compose = { services: Record<string, Service> };

const COMPOSE_FILES = ["docker-compose.yaml"];
const compose = (file: string) => load(read("deploy", "compose", file)) as Compose;

function env(service: Service): Record<string, string> {
  const raw = service.environment ?? {};
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw.map((item) => item.split(/=(.*)/s).slice(0, 2) as [string, string]));
  }
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, String(value)]));
}

const roleOf = (file: string, name: string) => env(compose(file).services[name]).PROCESS_ROLE;

function effectiveEnv(file: string, name: string): Record<string, string> {
  const service = compose(file).services[name];
  const base = service.extends ? effectiveEnv(file, service.extends.service) : {};
  const raw = service.environment;
  const anchor = raw && !Array.isArray(raw) ? raw["<<"] : undefined;
  const merged = typeof anchor === "object" && anchor !== null ? env({ environment: anchor as Record<string, unknown> }) : {};
  const own = Object.fromEntries(Object.entries(env(service)).filter(([key]) => key !== "<<"));
  return { ...base, ...merged, ...own };
}

describe.each(COMPOSE_FILES)("%s", (file) => {
  it("runs one service per role of the image, each under its own PROCESS_ROLE", () => {
    expect(roleOf(file, "chat")).toBe("chat");
    expect(roleOf(file, "api")).toBe("api");
    expect(roleOf(file, "agent-worker")).toBe("worker");
    expect(roleOf(file, "folder-cards-worker")).toBe("folder-cards-worker");
  });

  it("gives the frontend the api service for HTTP and the chat service for the socket", () => {
    const frontend = env(compose(file).services.frontend);

    expect(frontend.BACKEND_URL).toContain("http://api:8000");
    expect(frontend.BACKEND_CHAT_URL).toContain("http://chat:8000");
  });

  it("points every other HTTP consumer of the backend at the api service", () => {
    const consumers = Object.entries(compose(file).services)
      .filter(([name]) => name !== "frontend")
      .map(([name, service]) => [name, env(service).BACKEND_URL] as const)
      .filter(([, url]) => url !== undefined);

    expect(consumers.map(([name]) => name)).toEqual(expect.arrayContaining(["housekeeping", "purger"]));
    for (const [name, url] of consumers) expect(url, name).toContain("http://api:8000");
  });

  it("starts the services that call the api role only after it is up", () => {
    const services = compose(file).services;
    for (const name of ["frontend", "housekeeping", "purger"]) {
      const dependsOn = services[name].depends_on ?? {};
      expect(Object.keys(dependsOn), name).toContain("api");
    }
  });

  it("holds the shared Qdrant ahead of every backend role and points each at it", () => {
    const services = compose(file).services;
    for (const name of ["chat", "api", "agent-worker", "folder-cards-worker"]) {
      expect(Object.keys(services[name].depends_on ?? {}), name).toContain("qdrant");
      const vars = effectiveEnv(file, name);
      expect(vars.QDRANT_URL, name).toContain("http://qdrant:6333");
      expect(vars.QDRANT_API_KEY, name).toBeDefined();
    }
  });

  it("runs Qdrant by default and no Chroma, nor anything that picks between the two", () => {
    const services = compose(file).services;
    expect(services.qdrant.profiles).toBeUndefined();
    expect(Object.keys(services).filter((name) => /chroma/i.test(name))).toEqual([]);
    for (const name of Object.keys(services)) {
      const retired = Object.keys(effectiveEnv(file, name)).filter(
        (k) => k.startsWith("CHROMA") || k === "VECTOR_BACKEND",
      );
      expect(retired, name).toEqual([]);
    }
  });

  it("gives Qdrant the Pulumi peers' keyless metrics port and write quotas", () => {
    const qdrant = env(compose(file).services.qdrant);
    expect(qdrant.QDRANT__SERVICE__METRICS_PORT).toBe("6336");
    expect(qdrant.QDRANT__STORAGE__QUOTAS__ENABLED).toBe("true");
    expect(qdrant.QDRANT__STORAGE__QUOTAS__MAX_RESIDENT_MEMORY_PERCENT).toBe("${QDRANT_QUOTA_MEMORY_PERCENT:-90}");
    expect(qdrant.QDRANT__STORAGE__QUOTAS__MAX_DISK_USAGE_PERCENT).toBe("${QDRANT_QUOTA_DISK_PERCENT:-85}");
  });
});

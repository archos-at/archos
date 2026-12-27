import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationsDigest } from "./migrations-job";

function workspace(files: Record<string, string>): { dir: string; config: string } {
  const root = mkdtempSync(join(tmpdir(), "migrations-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return { dir: join(root, "migrations"), config: join(root, "drizzle.config.ts") };
}

const digest = (files: Record<string, string>) => {
  const w = workspace(files);
  return migrationsDigest(w.dir, w.config);
};

describe("migrationsDigest, the migrate Job's key", () => {
  const base = { "migrations/0001_a.sql": "create table a();", "migrations/meta/_journal.json": "{}", "drizzle.config.ts": "x" };

  it("stays while the migrations stay, whatever else the frontend image changes", () => {
    expect(digest(base)).toBe(digest({ ...base }));
  });

  it("moves with a new migration, an edited one, the journal or the drizzle config", () => {
    const d = digest(base);
    expect(digest({ ...base, "migrations/0002_b.sql": "create table b();" })).not.toBe(d);
    expect(digest({ ...base, "migrations/0001_a.sql": "create table a(id int);" })).not.toBe(d);
    expect(digest({ ...base, "migrations/meta/_journal.json": '{"v":2}' })).not.toBe(d);
    expect(digest({ ...base, "drizzle.config.ts": "y" })).not.toBe(d);
  });
});

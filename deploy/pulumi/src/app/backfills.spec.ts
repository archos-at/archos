import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COUNT_RUNNER, SQL_RUNNER, loadBackfills, sqlFiles } from "./backfills";

const MARKER = "drop after release 2026-W50";

function registry(entries: Record<string, { manifest: string; files?: Record<string, string> }>): string {
  const dir = mkdtempSync(join(tmpdir(), "backfills-"));
  for (const runner of [SQL_RUNNER, COUNT_RUNNER]) writeFileSync(join(dir, runner), "#!/bin/sh\n");
  for (const [name, { manifest, files }] of Object.entries(entries)) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "backfill.json"), manifest);
    for (const [file, text] of Object.entries(files ?? {})) writeFileSync(join(dir, name, file), text);
  }
  return dir;
}

const sql = (extra = "") =>
  `{"expires": "${MARKER}",\n  "kind": "sql",\n  "phase": "after-switch",\n  "dryRun": "dry-run.sql",\n  "apply": "apply.sql"${extra}\n}\n`;
const SQL_FILES = { "dry-run.sql": "SELECT 'a', 0;", "apply.sql": "SELECT 1;" };

describe("the backfill registry", () => {
  it("reads every registered backfill in the repository", () => {
    const all = loadBackfills();
    expect(all.map((b) => b.name)).toEqual(
      expect.arrayContaining(["agent-document-namespace", "agent-document-namespace-metadata"]),
    );
    expect(all.find((b) => b.name === "agent-document-namespace-metadata")).toMatchObject({
      kind: "sql",
      phase: "after-switch",
      database: "jobs",
    });
    for (const name of ["document-metadata-document-id", "qdrant-document-id-stamp", "files-adopt-stored-objects"]) {
      expect(all.find((b) => b.name === name), name).toMatchObject({ kind: "backend", phase: "after-switch" });
    }
  });

  it("reads a SQL backfill and its files, in name order", () => {
    const dir = registry({ "b-two": { manifest: sql(), files: SQL_FILES }, "a-one": { manifest: sql(), files: SQL_FILES } });
    const all = loadBackfills(dir);
    expect(all.map((b) => b.name)).toEqual(["a-one", "b-two"]);
    expect(Object.keys(sqlFiles(all, dir)).sort()).toEqual([
      "a-one.apply.sql",
      "a-one.dry-run.sql",
      "b-two.apply.sql",
      "b-two.dry-run.sql",
      "run-count.sh",
      "run-sql.sh",
    ]);
  });

  it("reads a count of any database and ships its one query", () => {
    const count = (database: string) =>
      `{"expires": "${MARKER}",\n  "kind": "count",\n  "phase": "after-switch",\n  "database": "${database}",\n  "count": "count.sql"\n}\n`;
    const files = { "count.sql": "SELECT 'a', 0;" };
    const dir = registry({ a: { manifest: count("app"), files }, c: { manifest: count("checkpoints"), files }, j: { manifest: count("jobs"), files } });
    const all = loadBackfills(dir);
    expect(all.map((b) => (b.kind === "count" ? b.database : null))).toEqual(["app", "checkpoints", "jobs"]);
    expect(Object.keys(sqlFiles(all, dir))).toEqual(expect.arrayContaining(["a.count.sql", "c.count.sql", "j.count.sql"]));
    expect(() => loadBackfills(registry({ x: { manifest: count("app") } }))).toThrow(/count must name/);
    expect(() => loadBackfills(registry({ x: { manifest: count("langfuse"), files } }))).toThrow(/database must be/);
  });

  it("refuses a manifest whose first line does not carry the expiry marker", () => {
    const manifest = `{\n  "expires": "${MARKER}",\n  "kind": "sql", "phase": "after-switch", "dryRun": "dry-run.sql", "apply": "apply.sql"\n}\n`;
    expect(() => loadBackfills(registry({ x: { manifest, files: SQL_FILES } }))).toThrow(/first line/);
  });

  it("refuses an expiry that is not a release week", () => {
    const manifest = sql().replace(MARKER, "drop after release soon");
    expect(() => loadBackfills(registry({ x: { manifest, files: SQL_FILES } }))).toThrow(/YYYY-Www/);
  });

  it("refuses an unknown phase or kind, and a missing file", () => {
    expect(() => loadBackfills(registry({ x: { manifest: sql().replace("after-switch", "whenever"), files: SQL_FILES } }))).toThrow(
      /phase must be/,
    );
    expect(() => loadBackfills(registry({ x: { manifest: sql().replace('"sql"', '"redis"'), files: SQL_FILES } }))).toThrow(
      /kind must be/,
    );
    expect(() => loadBackfills(registry({ x: { manifest: sql(), files: { "dry-run.sql": "" } } }))).toThrow(/apply must name/);
  });

  it("runs SQL against the app database unless the manifest names the jobs database", () => {
    const dir = registry({
      app: { manifest: sql(), files: SQL_FILES },
      jobs: { manifest: sql(',\n  "database": "jobs"'), files: SQL_FILES },
    });
    expect(loadBackfills(dir).map((b) => (b.kind === "sql" ? b.database : null))).toEqual(["app", "jobs"]);
    expect(() =>
      loadBackfills(registry({ x: { manifest: sql(',\n  "database": "checkpoints"'), files: SQL_FILES } })),
    ).toThrow(/database must be/);
  });

  it("refuses a Qdrant, backend or workspace backfill without a command", () => {
    for (const kind of ["qdrant", "backend", "workspace"]) {
      const manifest = `{"expires": "${MARKER}",\n  "kind": "${kind}",\n  "phase": "before-readers",\n  "command": []\n}\n`;
      expect(() => loadBackfills(registry({ x: { manifest } })), kind).toThrow(/command/);
    }
  });

  it("reads a backend backfill's command", () => {
    const manifest = `{"expires": "${MARKER}",\n  "kind": "backend",\n  "phase": "after-switch",\n  "command": ["python", "/app/scripts/x.py"]\n}\n`;
    expect(loadBackfills(registry({ x: { manifest } }))).toEqual([
      { name: "x", expires: MARKER, phase: "after-switch", kind: "backend", command: ["python", "/app/scripts/x.py"] },
    ]);
  });
});

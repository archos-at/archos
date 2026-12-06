import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { after, before, test } from "node:test";
import { startBrowserRenderer } from "./browser-harness.mjs";
import { startRunner } from "./harness.mjs";

const SKILLS = process.env.SKILLS_DIR;
const MOUNT = "/workspace/skills/";
const BROWSER = /from\s+["']@cloudflare\/puppeteer["']/;
const MAGIC = { ".docx": "PK", ".xlsx": "PK", ".pptx": "PK", ".pdf": "%PDF-", ".svg": "<svg", ".png": "\x89PNG" };

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)])),
  );
  return nested.flat().sort();
}

if (!SKILLS) {
  test("every script of every skill runs in the isolate", { skip: "SKILLS_DIR is unset: export the skills from dev and point SKILLS_DIR at the unpacked folders" }, () => {});
} else {
  let renderer;
  let runner;
  let noBrowser = null;
  before(async () => {
    renderer = await startBrowserRenderer({ sessions: 2 }).catch((error) => {
      noBrowser = error.message.split("\n")[0];
      return null;
    });
    runner = await startRunner({ slots: 2, ...(renderer ? { browserAddr: renderer.addr } : {}) });
  });
  after(async () => {
    await runner?.stop();
    await renderer?.stop();
  });

  async function run(name, source, files) {
    const { http, body } = await runner.run({ source, language: "ts", files, timeoutMs: 60000 });
    assert.equal(http, 200, name);
    return body;
  }

  const folders = (await readdir(SKILLS, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const skill of folders) {
    const root = join(SKILLS, skill);
    const paths = await walk(root);
    const scripts = paths.filter((path) => dirname(relative(root, path)) === "scripts");
    if (scripts.length === 0) continue;

    test(`every script of ${skill} runs in the isolate, its folder at ${MOUNT}${skill}/, like one conversation`, async (t) => {
      const mounted = await Promise.all(
        paths.map(async (path) => ({ path: `${MOUNT}${skill}/${relative(root, path)}`, base64: (await readFile(path)).toString("base64") })),
      );
      const sources = new Map(await Promise.all(scripts.map(async (path) => [relative(root, path), await readFile(path, "utf8")])));
      const inputs = [];
      const kept = new Map();
      const failed = new Map();
      let pending = [...sources.keys()].filter((name) => {
        if (renderer || !BROWSER.test(sources.get(name))) return true;
        t.diagnostic(`${name} skipped: it needs the browser renderer (${noBrowser})`);
        return false;
      });
      const samples = pending.filter((name) => name.startsWith("scripts/sample-"));
      for (const name of samples) {
        const body = await run(name, sources.get(name), mounted);
        assert.equal(body.status, "ok", `${name}: ${body.stderr}`);
        inputs.push(...body.files.filter((file) => !file.path.startsWith(MOUNT)).map((file) => ({ ...file, path: file.path.replace("/workspace/", "/workspace/in/") })));
      }
      pending = pending.filter((name) => !samples.includes(name));

      while (pending.length > 0) {
        const before = pending.length;
        for (const name of [...pending]) {
          const files = [...mounted, ...inputs, ...[...kept].map(([path, base64]) => ({ path, base64 }))];
          const body = await run(name, sources.get(name), files);
          if (body.status !== "ok") {
            failed.set(name, body.stderr || body.error || body.status);
            continue;
          }
          failed.delete(name);
          pending = pending.filter((other) => other !== name);
          for (const file of body.files) {
            if (file.path.startsWith(MOUNT) || file.path.startsWith("/workspace/in/")) continue;
            const magic = MAGIC[file.path.slice(file.path.lastIndexOf("."))];
            if (magic) assert.ok(Buffer.from(file.base64, "base64").toString("latin1").startsWith(magic), `${name}: ${file.path}`);
            kept.set(file.path, file.base64);
          }
          t.diagnostic(`${name}: ok`);
        }
        if (pending.length === before) break;
      }
      assert.deepEqual(Object.fromEntries(failed), {}, "scripts that failed even after every other script of the skill had run");
    });
  }
}

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { startBrowserRenderer } from "./browser-harness.mjs";
import { startRunner } from "./harness.mjs";

const MOUNT = "/workspace/skills/";
const DESIGN = fileURLToPath(new URL("../../workspace/shared/document-design/default/", import.meta.url));
const BROWSER = /from\s+["']@cloudflare\/puppeteer["']/;
const MAGIC = { ".docx": "PK", ".xlsx": "PK", ".pptx": "PK", ".pdf": "%PDF-", ".svg": "<svg", ".png": "\x89PNG" };
const THEME_PART = { ".docx": "word/theme/theme1.xml", ".xlsx": "xl/theme/theme1.xml", ".pptx": "ppt/theme/theme1.xml" };

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)])),
  );
  return nested.flat().sort();
}

async function folderAt(root) {
  return new Map(await Promise.all((await walk(root)).map(async (path) => [relative(root, path), await readFile(path)])));
}

async function skillFolders(dir) {
  if (!dir) return new Map();
  const names = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  return new Map(await Promise.all(names.map(async (name) => [name, await folderAt(join(dir, name))])));
}

const design = await folderAt(DESIGN);
design.set("manifest.json", Buffer.from(JSON.stringify({ ...JSON.parse(design.get("manifest.json")), locale: "de" })));
const officeTheme = design.get("build/office-theme.xml").toString("utf8");
const designFaces = JSON.parse(design.get("manifest.json")).fonts.map((font) => font.file.replace(/^fonts\/|\.ttf$/g, ""));
const palette = Object.values(JSON.parse(design.get("design.json")).color).flat().map((slot) => slot.value.slice(1).toUpperCase());
const designMount = [...design].map(([path, bytes]) => ({ path: `/workspace/design/${path}`, base64: bytes.toString("base64") }));
const folders = await skillFolders(process.env.SKILLS_DIR);

async function looksOf(path, bytes) {
  const extension = path.slice(path.lastIndexOf("."));
  if (extension === ".pdf") {
    const faces = [...bytes.toString("latin1").matchAll(/\/FontName\s*\/[A-Z]{6}\+(\S+)/g)].map((match) => match[1]);
    return { designFace: faces.some((face) => designFaces.includes(face)) };
  }
  if (!THEME_PART[extension]) return {};
  const zip = await JSZip.loadAsync(bytes);
  const theme = await zip.file(THEME_PART[extension])?.async("string");
  const fonts = Object.keys(zip.files).filter((name) => /^(word|ppt)\/fonts\//.test(name));
  const slides = await Promise.all(Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).map((name) => zip.file(name).async("string")));
  const offPalette = [...new Set(slides.flatMap((xml) => [...xml.matchAll(/srgbClr val="([0-9A-Fa-f]{6})"/g)].map((match) => match[1].toUpperCase())))].filter((hex) => !palette.includes(hex));
  return {
    designTheme: theme === officeTheme,
    ...(extension === ".docx" || extension === ".pptx" ? { embedsFace: fonts.length > 0 } : {}),
    ...(extension === ".pptx" ? { offPalette } : {}),
  };
}

if (folders.size === 0) {
  test("every script of every skill runs in the isolate", { skip: "SKILLS_DIR is unset: task runner:test writes the seeded folders (build/seeded-skills.mjs), or export the skills from dev" }, () => {});
}

test("no skill imports house-style: a file's look comes from /workspace/design/", () => {
  const importing = [...folders].flatMap(([name, files]) =>
    [...files].filter(([path, bytes]) => path.startsWith("scripts/") && /["']house-style["']/.test(bytes.toString("utf8"))).map(([path]) => `${name}/${path}`),
  );
  assert.deepEqual(importing, []);
});

let renderer;
let runner;
let noBrowser = null;
before(async () => {
  if (folders.size === 0) return;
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
  const { http, body } = await runner.runWhenFree({ source, language: "ts", files, timeoutMs: 60000 });
  assert.equal(http, 200, name);
  return body;
}

const made = new Map();

for (const [skill, files] of folders) {
  const scripts = [...files.keys()].filter((path) => /^scripts\/[^/]+$/.test(path));
  if (scripts.length === 0) continue;

  test(`every script of ${skill} runs in the isolate, its folder at ${MOUNT}${skill}/ beside the design system, like one conversation`, async (t) => {
    const mounted = [...designMount, ...[...files].map(([path, bytes]) => ({ path: `${MOUNT}${skill}/${path}`, base64: bytes.toString("base64") }))];
    const sources = new Map(scripts.map((path) => [path, files.get(path).toString("utf8")]));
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
      inputs.push(...body.files.filter((file) => file.path.startsWith("/workspace/") && !file.path.startsWith(MOUNT) && !file.path.startsWith("/workspace/design/")).map((file) => ({ ...file, path: file.path.replace("/workspace/", "/workspace/in/") })));
    }
    pending = pending.filter((name) => !samples.includes(name));

    while (pending.length > 0) {
      const before = pending.length;
      for (const name of [...pending]) {
        const body = await run(name, sources.get(name), [...mounted, ...inputs, ...[...kept].map(([path, base64]) => ({ path, base64 }))]);
        if (body.status !== "ok") {
          failed.set(name, body.stderr || body.error || body.status);
          continue;
        }
        failed.delete(name);
        pending = pending.filter((other) => other !== name);
        for (const file of body.files) {
          if (file.path.startsWith(MOUNT) || file.path.startsWith("/workspace/in/") || file.path.startsWith("/workspace/design/")) continue;
          const bytes = Buffer.from(file.base64, "base64");
          const magic = MAGIC[file.path.slice(file.path.lastIndexOf("."))];
          if (magic) assert.ok(bytes.toString("latin1").startsWith(magic), `${name}: ${file.path}`);
          if (!kept.has(file.path)) made.set(`${skill}:${file.path}`, await looksOf(file.path, bytes));
          kept.set(file.path, file.base64);
        }
        t.diagnostic(`${name}: ok`);
      }
      if (pending.length === before) break;
    }
    assert.deepEqual(Object.fromEntries(failed), {}, "scripts that failed even after every other script of the skill had run");
  });
}

test("each format skill's own file carries the design system (a file made from a person's template keeps that template's look)", { skip: ["pdf", "docx", "xlsx", "pptx"].every((name) => folders.has(name)) ? false : "SKILLS_DIR holds no format skills" }, () => {
  const looks = Object.fromEntries([...made].filter(([key]) => /^(pdf|docx|xlsx|pptx):/.test(key)));
  for (const key of ["docx:/workspace/Building-description.docx", "xlsx:/workspace/Room-schedule.xlsx", "pptx:/workspace/Client-meeting.pptx"]) {
    assert.equal(looks[key]?.designTheme, true, `${key} carries build/office-theme.xml (${JSON.stringify(looks)})`);
  }
  assert.equal(looks["docx:/workspace/Building-description.docx"].embedsFace, true, "Word embeds the design system's face");
  assert.equal(looks["pptx:/workspace/Client-meeting.pptx"].embedsFace, true, "PowerPoint embeds the design system's faces the deck uses");
  assert.deepEqual(looks["pptx:/workspace/Client-meeting.pptx"].offPalette, [], "every colour on a slide is the design system's: a slot name like \"muted\" reaches pptxgenjs as its colour, not as black");
  assert.equal(looks["pdf:/workspace/File-note.pdf"]?.designFace, true, `the Typst memo is set in the design system's face (${JSON.stringify(looks)})`);
  assert.equal(looks["docx:/workspace/Letter.docx"]?.designTheme, false, "a letter written into the person's letterhead keeps its theme");
});

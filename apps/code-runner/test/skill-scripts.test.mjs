import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { startBrowserRenderer } from "./browser-harness.mjs";
import { compile } from "../../workspace/shared/document-design/compiler/index.mjs";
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

const IMPORTED = /\/workspace\/skills\/([A-Za-z0-9][A-Za-z0-9_-]*)\//g;
function skillsOf(name, seen = new Set()) {
  if (seen.has(name) || !folders.has(name)) return seen;
  seen.add(name);
  for (const [path, bytes] of folders.get(name)) {
    if (/\.(m?js|ts|py)$/.test(path)) for (const [, other] of bytes.toString("utf8").matchAll(IMPORTED)) skillsOf(other, seen);
  }
  return seen;
}
const mountOf = (name) => [...skillsOf(name)].flatMap((skill) => [...folders.get(skill)].map(([path, bytes]) => ({ path: `${MOUNT}${skill}/${path}`, base64: bytes.toString("base64") })));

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
const values = new Map();

for (const [skill, files] of folders) {
  const scripts = [...files.keys()].filter((path) => /^scripts\/[^/]+$/.test(path));
  if (scripts.length === 0) continue;

  test(`every script of ${skill} runs in the isolate, its folder at ${MOUNT}${skill}/ beside the design system and the skills it imports, like one conversation`, async (t) => {
    const mounted = [...designMount, ...mountOf(skill)];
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
        if (body.value?.path) values.set(`${skill}:${body.value.path}`, body.value);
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
  assert.deepEqual(values.get("pptx:/workspace/Client-meeting.pptx"), { path: "/workspace/Client-meeting.pptx", theme: true, overlaps: [], leftovers: [], orphans: [] }, "the example deck's save() measures it and finds nothing to fix");
  assert.equal(looks["pdf:/workspace/File-note.pdf"]?.designFace, true, `the Typst memo is set in the design system's face (${JSON.stringify(looks)})`);
  assert.equal(looks["docx:/workspace/Letter.docx"]?.designTheme, false, "a letter written into the person's letterhead keeps its theme");
});

test("an office's design language reaches its Word, PowerPoint and Excel files, not only its rules", { skip: ["docx", "xlsx", "pptx"].every((name) => folders.has(name)) ? false : "SKILLS_DIR holds no format skills" }, async () => {
  const spoken = { ...JSON.parse(design.get("design.json")), language: { titles: "strong", accent: "titles", tables: "grid", corners: "round" } };
  const { files } = compile({ design: spoken, readme: "", files: new Map([...design].filter(([path]) => path.startsWith("fonts/"))), scope: "organization" });
  const own = new Map([...design, ["design.json", JSON.stringify(spoken)], ...files]);
  own.set("manifest.json", JSON.stringify({ ...JSON.parse(files.get("manifest.json")), locale: "de" }));
  const mount = [...own].map(([path, content]) => ({ path: `/workspace/design/${path}`, base64: Buffer.from(content).toString("base64") }));
  const part = async (skill, script, name, path) => {
    const body = await run(name, `export { default } from "${MOUNT}${skill}/scripts/${script}.js";`, [...mount, ...mountOf(skill)]);
    assert.equal(body.status, "ok", body.stderr);
    return (await JSZip.loadAsync(Buffer.from(body.files.find((file) => file.path === `/workspace/${name}`).base64, "base64"))).file(path).async("string");
  };
  const accent = spoken.color.accent.value.slice(1).toUpperCase();
  assert.match(await part("docx", "report", "Building-description.docx", "word/document.xml"), /<w:left w:val="single"/);
  assert.match(await part("pptx", "example-deck", "Client-meeting.pptx", "ppt/slides/slide6.xml"), /prst="roundRect"/);
  assert.match(await part("pptx", "example-deck", "Client-meeting.pptx", "ppt/slides/slide2.xml"), new RegExp(`srgbClr val="${accent}"/></a:solidFill><a:latin typeface="[^"]*Semibold"`));
  assert.match(await part("xlsx", "room-schedule", "Room-schedule.xlsx", "xl/styles.xml"), /<left style="hair">/);
});

test("a deck's slip stops the run and names the fix, where pptxgenjs would write a wrong or broken file", { skip: folders.has("pptx") ? false : "SKILLS_DIR holds no pptx skill" }, async () => {
  const mounted = [...designMount, ...mountOf("pptx")];
  const source = `import { newDeck } from "${MOUNT}pptx/scripts/deck.js";
export default async function () {
  const { pptx } = await newDeck();
  const slips = {
    colour: () => pptx.addSlide({ masterName: "Page" }).addText("x", { x: 1, y: 1, w: 2, h: 1, color: "mutted" }),
    alpha: () => pptx.addSlide({ masterName: "Page" }).addShape(pptx.ShapeType.rect, { x: 1, y: 1, w: 1, h: 1, fill: { color: "C42B1C80" } }),
    layout: () => pptx.addSlide({ masterName: "Pgae" }),
    placeholder: () => pptx.addSlide({ masterName: "Page" }).addText("x", { placeholder: "title" }),
  };
  return Object.fromEntries(Object.entries(slips).map(([name, slip]) => { try { slip(); return [name, null]; } catch (error) { return [name, error.message]; } }));
}`;
  const body = await run("slips", source, mounted);
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value.colour ?? "", /"mutted" is neither a slot \(paper, ink, .*\) nor six hex digits/);
  assert.match(body.value.alpha ?? "", /alpha.*transparency/);
  assert.match(body.value.layout ?? "", /no layout "Pgae": the layouts are "Page"/);
  assert.match(body.value.placeholder ?? "", /no placeholders, not "title"/);
});

test("a deck's slip that has one meaning is made right: no layout named, a column chart, a shadow cast up, a stray control character, an option left undefined, a picture by path", { skip: folders.has("pptx") ? false : "SKILLS_DIR holds no pptx skill" }, async () => {
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const mounted = [...designMount, { path: "/workspace/plan.png", base64: pixel }, ...mountOf("pptx")];
  const source = `import { newDeck } from "${MOUNT}pptx/scripts/deck.js";
export default async function () {
  const deck = await newDeck({ title: "t", footer: "Haus Linde" });
  const slide = deck.pptx.addSlide();
  slide.addText("Kosten\\vund Termine", { x: 0.6, y: 0.5, w: 8, h: 0.6, color: undefined, shadow: { type: "outer", offset: -2, angle: 45, blur: 3, opacity: 0.3, color: "ink" } });
  slide.addChart("column", [{ name: "Kosten", labels: ["A", "B"], values: [1, 2] }], { x: 0.6, y: 1.3, w: 4, h: 3 });
  slide.addImage({ path: "/workspace/plan.png", x: 5, y: 1.3, w: 2, h: 2 });
  return deck.save("Slip.pptx");
}`;
  const body = await run("slips made right", source, mounted);
  assert.equal(body.status, "ok", body.stderr);
  const zip = await JSZip.loadAsync(Buffer.from(body.files.find((file) => file.path === "/workspace/Slip.pptx").base64, "base64"));
  const read = (name) => zip.file(name).async("string");
  const layout = (await read("ppt/slides/_rels/slide1.xml.rels")).match(/slideLayouts\/(slideLayout\d+\.xml)/)[1];
  assert.match(await read(`ppt/slideLayouts/${layout}`), /<p:cSld name="Page"/, "a slide without masterName takes the Page layout, footer and number");
  assert.match(await read("ppt/charts/chart1.xml"), /<c:barDir val="col"\/>/, "\"column\" is a bar chart with barDir col");
  const xml = await read("ppt/slides/slide1.xml");
  assert.match(xml, /<a:outerShdw [^>]*dist="\d+" dir="13500000"/, "a negative offset casts the shadow the other way, 45° + 180°");
  assert.doesNotMatch(xml, /\v/, "a vertical tab is a line break, not a character that breaks the XML");
  assert.ok(Object.keys(zip.files).some((name) => /^ppt\/media\/.+\.png$/.test(name)), "a picture given by path is read from the run's files");
});

test("save() measures a table by its rows and reads a chart's text for leftovers", { skip: folders.has("pptx") ? false : "SKILLS_DIR holds no pptx skill" }, async () => {
  const mounted = [...designMount, ...mountOf("pptx")];
  const source = `import { newDeck } from "${MOUNT}pptx/scripts/deck.js";
export default async function () {
  const deck = await newDeck({ title: "t", footer: "Haus Linde" });
  const rows = Array.from({ length: 10 }, (_, i) => [String(i + 1), "Die Anschlussdetails der Fenster an die Außendämmung sind mit dem Fensterbauer abzustimmen und freizugeben."]);
  deck.pptx.addSlide().addTable(rows, { x: 0.6, y: 1.2, w: 8.8, colW: [1, 7.8], fontSize: 14 });
  deck.pptx.addSlide().addChart("bar", [{ name: "Kosten", labels: ["A", "B"], values: [1, 2] }], { x: 0.6, y: 1.2, w: 6, h: 3, showTitle: true, title: "TODO" });
  return deck.save("Measured.pptx");
}`;
  const body = await run("measured", source, mounted);
  assert.equal(body.status, "ok", body.stderr);
  assert.ok(body.value.overlaps.some((finding) => /^slide 1: the table .* past the slide's bottom edge/.test(finding)), JSON.stringify(body.value.overlaps));
  assert.deepEqual(body.value.leftovers, ["TODO"]);
});

test("a design system that names its own slide frame places the deck in it, millimetres to inches", { skip: folders.has("pptx") ? false : "SKILLS_DIR holds no pptx skill" }, async () => {
  const own = { ...JSON.parse(design.get("design.json")), slide: { margin: { top: 25.4, side: 50.8, bottom: 12.7 }, gap: 12.7 } };
  const mounted = [
    ...designMount.filter((file) => file.path !== "/workspace/design/design.json"),
    { path: "/workspace/design/design.json", base64: Buffer.from(JSON.stringify(own)).toString("base64") },
    ...mountOf("pptx"),
  ];
  const source = `import { newDeck } from "${MOUNT}pptx/scripts/deck.js";
export default async function () {
  const { frame, area, columns } = await newDeck();
  return { frame, area, columns: columns(area, 2) };
}`;
  const body = await run("frame", source, mounted);
  assert.equal(body.status, "ok", body.stderr);
  const { frame, area, columns } = body.value;
  assert.deepEqual([area.x, area.y, area.w, frame.gap, frame.footer], [2, 1, 6, 0.5, 5.125], "1 in top, 2 in sides, 0.5 in bottom and gap");
  assert.equal(columns[1].x - (columns[0].x + columns[0].w), 0.5, "columns() keeps the design system's gap");
});

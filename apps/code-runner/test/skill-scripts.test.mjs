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
    if (process.env.BROWSER_RENDERER_CHROME) throw error;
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

const FORMATS = {
  docx: { script: "report", file: "Building-description.docx" },
  xlsx: { script: "room-schedule", file: "Room-schedule.xlsx" },
  pptx: { script: "example-deck", file: "Client-meeting.pptx" },
  pdf: { script: "memo", file: "File-note.pdf" },
};
const noFormats = Object.keys(FORMATS).every((name) => folders.has(name)) ? false : "SKILLS_DIR holds no format skills";
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><path fill="#1f3f6b" d="M0 0h160v40H0z"/></svg>';
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** The example file of each format in a look: its parts as one text by path, the PDF as its bytes. */
async function madeIn(language, { formats = Object.keys(FORMATS), accent = "#1f3f6b", change = () => {}, logoPng } = {}) {
  const own = { ...structuredClone(JSON.parse(design.get("design.json"))), ...(language ? { language } : {}) };
  own.color.accent.value = accent;
  const source = new Map([...design].filter(([path]) => /^(fonts|assets|templates)\//.test(path)));
  change(own, source);
  const { files } = compile({ design: own, readme: language ? "" : "The office's rules.", files: source, scope: "organization", logoPng });
  const kept = [...design].filter(([path]) => !path.startsWith("fonts/"));
  const look = new Map([...kept, ...source, ["design.json", JSON.stringify(own)], ...files]);
  look.set("manifest.json", JSON.stringify({ ...JSON.parse(files.get("manifest.json")), locale: "de" }));
  const mount = [...look].map(([path, content]) => ({ path: `/workspace/design/${path}`, base64: Buffer.from(content).toString("base64") }));
  const answers = await Promise.all(
    formats.map(async (format) => {
      const { script, file } = FORMATS[format];
      const body = await run(file, `export { default } from "${MOUNT}${format}/scripts/${script}.js";`, [...mount, ...mountOf(format)]);
      assert.equal(body.status, "ok", `${file} in ${JSON.stringify(language)}: ${body.stderr}`);
      if (format === "pptx") assert.deepEqual(body.value.overlaps, [], `slides in ${JSON.stringify(language)}`);
      const bytes = Buffer.from(body.files.find((made) => made.path === `/workspace/${file}`).base64, "base64");
      if (format === "pdf") return [format, bytes];
      const zip = await JSZip.loadAsync(bytes);
      const parts = await Promise.all(Object.keys(zip.files).filter((name) => /\.(xml|rels)$/.test(name)).map(async (name) => [name, await zip.file(name).async("string")]));
      return [format, new Map([...parts, ["names", Object.keys(zip.files).join("\n")]])];
    }),
  );
  return Object.fromEntries(answers);
}

const PART = { docx: "word/document.xml", xlsx: "xl/styles.xml" };
const slidesOf = (parts) => [...parts].filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).map(([, xml]) => xml).join("\n");
const shown = (made, format) => (format === "pdf" ? made.pdf.toString("latin1").replace(/\/(ID|CreationDate|ModDate)[^\n]*/g, "") : format === "pptx" ? slidesOf(made.pptx) : `${made[format].get(PART[format])}${made[format].get("xl/worksheets/sheet1.xml") ?? ""}${made[format].get("word/styles.xml") ?? ""}`);

test("every choice of an office's design language shows in the formats it speaks about", { skip: noFormats }, async () => {
  const house = await madeIn({});
  const CARRIED = {
    titles: ["strong", ["docx", "xlsx", "pptx", "pdf"]],
    align: ["center", ["docx", "xlsx", "pptx", "pdf"]],
    accent: ["titles", ["docx", "xlsx", "pptx", "pdf"]],
    tables: ["grid", ["docx", "xlsx", "pptx", "pdf"]],
    figures: ["plain", ["docx", "xlsx", "pptx", "pdf"]],
    corners: ["round", ["pptx", "pdf"]],
  };
  for (const [axis, [choice, formats]] of Object.entries(CARRIED)) {
    const own = await madeIn({ [axis]: choice }, { formats });
    for (const format of formats) assert.notEqual(shown(own, format), shown(house, format), `${axis}: ${choice} changes nothing in ${format}`);
  }
  assert.ok(!house.docx.get(PART.docx).includes('<w:left w:val="single" w:color="1F3F6B"'), "a finding stands on the band, without a coloured bar beside it");
});

/** The same face, marked as its family's bold: OS/2 fsSelection, bit 5. */
function asBold(font) {
  const bytes = Buffer.from(font);
  const table = Array.from({ length: bytes.readUInt16BE(4) }, (_, index) => 12 + index * 16).find((at) => bytes.toString("latin1", at, at + 4) === "OS/2");
  const at = bytes.readUInt32BE(table + 8) + 62;
  bytes.writeUInt16BE((bytes.readUInt16BE(at) & ~0x40) | 0x20, at);
  return bytes;
}

test("a light accent fills the head of a table as given, writes in a darker tone, and a family of a regular and a bold turns bold where weight is meant", { skip: noFormats }, async () => {
  const language = { titles: "strong", align: "center", accent: "figures", tables: "head", figures: "plain" };
  const change = (own, source) => {
    const regular = own.type.body.files[own.type.body.weight];
    const [weight, heavier] = Object.entries(own.type.heading.files).filter(([key]) => /^\d+$/.test(key)).at(-1);
    source.set(heavier, asBold(source.get(heavier)));
    const face = { ...own.type.body, files: { [own.type.body.weight]: regular, [weight]: heavier } };
    own.type.heading = structuredClone(face);
    own.type.body = structuredClone(face);
    const named = [...Object.values(face.files), ...Object.values(own.type.mono.files)];
    for (const path of [...source.keys()]) if (/\.(ttf|otf)$/.test(path) && !named.includes(path)) source.delete(path);
  };
  const { docx, xlsx, pptx } = await madeIn(language, { accent: "#ffd400", formats: ["docx", "xlsx", "pptx"], change });
  assert.match(docx.get(PART.docx), /<w:shd [^>]*w:fill="FFD400"/i);
  assert.doesNotMatch(docx.get(PART.docx), /<w:color w:val="FFD400"/i, "text never takes the accent as it is");
  assert.match(xlsx.get(PART.xlsx), /<fgColor rgb="FFFFD400"\/>/i);
  const slides = slidesOf(pptx);
  assert.match(slides, /<a:tcPr[^>]*>(?:(?!<\/a:tcPr>).)*srgbClr val="FFD400"/i);
  assert.doesNotMatch(slides, /<a:rPr[^>]*>(?:<a:ln>.*?<\/a:ln>)?<a:solidFill><a:srgbClr val="FFD400"/i);
  assert.match(slides, /<a:rPr[^>]* b="1"/, "the slide's strong title is the family's bold");
  assert.match(xlsx.get(PART.xlsx), /<b\/>/);
});

test("an accent that hardly shows on paper leaves the head of a table a rule of its own", { skip: noFormats }, async () => {
  const rule = JSON.parse(design.get("design.json")).color.lineStrong.value.slice(1).toUpperCase();
  const { docx, xlsx, pptx } = await madeIn({ tables: "head" }, { accent: "#fafafa", formats: ["docx", "xlsx", "pptx", "pdf"] });
  assert.match(docx.get(PART.docx), new RegExp(`<w:bottom w:val="single" w:color="${rule}"`));
  assert.match(xlsx.get(PART.xlsx), new RegExp(`<bottom style="thin"><color rgb="FF${rule}"/>`));
  assert.match(slidesOf(pptx), new RegExp(`<a:lnB[^>]*><a:solidFill><a:srgbClr val="${rule}"/>`));
});

test("the key figure that is the finding stands in ink where the accent colours the figures, in every format", { skip: noFormats }, async () => {
  const [accent, ink] = ["1F3F6B", JSON.parse(design.get("design.json")).color.ink.value.slice(1).toUpperCase()];
  const change = (own, source) => {
    own.assets.logo = "assets/7f3a-mark.svg";
    source.set("assets/7f3a-mark.svg", Buffer.from(LOGO));
  };
  const { docx, pptx } = await madeIn({ accent: "figures" }, { change, formats: ["docx", "pptx"] });
  const toneOf = (xml, tag, text, color) => xml.split(`<${tag}:r>`).slice(1).map((rest) => rest.split(`</${tag}:r>`)[0]).filter((run) => run.includes(`>${text}</${tag}:t>`)).map((run) => color.exec(run)[1]);
  assert.deepEqual(toneOf(docx.get(PART.docx), "w", "05.12.2026", /<w:color w:val="(\w+)"/), [ink]);
  assert.ok(toneOf(docx.get(PART.docx), "w", "6", /<w:color w:val="(\w+)"/).includes(accent));
  assert.ok(toneOf(slidesOf(pptx), "a", "+39.000", /<a:srgbClr val="(\w+)"/).every((tone) => tone === ink));
  const own = { ...JSON.parse(design.get("design.json")), language: { accent: "figures" } };
  own.color.accent.value = `#${accent.toLowerCase()}`;
  const { files } = compile({ design: own, readme: "", files: new Map([...design].filter(([path]) => /^(fonts|assets|templates)\//.test(path))), scope: "organization" });
  const mount = [...new Map([...design, ["design.json", JSON.stringify(own)], ...files])].map(([path, content]) => ({ path: `/workspace/design/${path}`, base64: Buffer.from(content).toString("base64") }));
  const source = `import { excelDesign, figures } from "${MOUNT}xlsx/scripts/room-schedule.js";
import { typstDesign } from "${MOUNT}pdf/scripts/memo.js";
import { compile } from "typst";
import { htmlDesign } from "${MOUNT}pdf/scripts/html-report.js";
export default async function () {
  const { styles, workbook, argb } = await excelDesign();
  const sheet = workbook.addWorksheet("x");
  figures(sheet, styles, argb, 1, [[1, "a", "0"], [2, "b", "0", { finding: true }]]);
  const { preamble } = await typstDesign();
  const drawn = async (mark) => Buffer.from(await compile(preamble + "#figures(([1], [a]), ([2], [b]" + mark + "))")).length;
  const { page } = await htmlDesign();
  return { excel: ["A1", "B1"].map((at) => sheet.getCell(at).font.color.argb), typst: [await drawn(""), await drawn(', "finding"')], preamble, html: page({ title: "", lang: "en", body: "" }) };
}`;
  const body = await run("figures", source, [...mount, ...mountOf("xlsx"), ...mountOf("pdf")]);
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value.excel, [`FF${accent}`, `FF${ink}`]);
  assert.notEqual(body.value.typst[0], body.value.typst[1], "the mark changes the Typst page");
  assert.match(body.value.preamble, new RegExp(`finding-tone = rgb\\("#${ink}"\\)`, "i"));
  assert.match(body.value.html, /\.figures \.found b \{ color: var\(--finding\)/);
  assert.match(body.value.html, new RegExp(`--finding: #${ink}`, "i"));
});

test("the office's logo stands on every page and slide, the page number on the other side", { skip: noFormats }, async () => {
  const change = (own, source) => {
    own.assets.logo = "assets/9c1e-logo.svg";
    source.set("assets/9c1e-logo.svg", Buffer.from(LOGO));
  };
  for (const [logo, furniture] of [["top-right", "header"], ["bottom-left", "footer"]]) {
    const { docx, xlsx, pptx, pdf } = await madeIn({ logo }, { change, logoPng: PNG });
    const holders = [...docx].filter(([name, xml]) => /^word\/(header|footer)\d+\.xml$/.test(name) && xml.includes("<w:drawing>")).map(([name]) => name.replace(/^word\/|\d+\.xml$/g, ""));
    assert.deepEqual(holders, [furniture], `Word, ${logo}`);
    assert.match(xlsx.get("names"), /xl\/media\/image\d+\.(png|svg)/, `Excel, ${logo}`);
    const layouts = [...pptx].filter(([name]) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name) && pptx.get("ppt/presentation.xml"));
    const used = [...pptx].filter(([name]) => /^ppt\/slides\/_rels\//.test(name)).map(([, xml]) => /slideLayout\d+\.xml/.exec(xml)[0]);
    for (const name of new Set(used)) assert.match(layouts.find(([path]) => path.endsWith(`/${name}`))[1], /<p:pic>/, `PowerPoint, ${logo}, ${name}`);
    assert.ok(pdf.length > 0);
  }
});

test("an office's own Word template keeps its page, header, footer and styles, whatever language Word named them in", { skip: noFormats }, async () => {
  const main = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const kinds = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${kinds}.template.main+xml"/><Override PartName="/word/styles.xml" ContentType="${kinds}.styles+xml"/><Override PartName="/word/header1.xml" ContentType="${kinds}.header+xml"/></Types>`);
  zip.file("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<w:document xmlns:w="${main}" xmlns:r="${rel}"><w:body><w:p/><w:sectPr><w:headerReference w:type="default" r:id="rId7"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="2268" w:right="1134" w:bottom="1700" w:left="1985" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  zip.file("word/_rels/document.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/styles" Target="styles.xml"/><Relationship Id="rId7" Type="${rel}/header" Target="header1.xml"/></Relationships>`);
  zip.file("word/styles.xml", `<w:styles xmlns:w="${main}"><w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/><w:rPr><w:caps/><w:color w:val="7A1F1F"/></w:rPr></w:style></w:styles>`);
  zip.file("word/header1.xml", `<w:hdr xmlns:w="${main}" xmlns:r="${rel}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:p><w:r><w:t>Atelier Vorlage</w:t></w:r><a:blip r:embed="rId1"/></w:p></w:hdr>`);
  zip.file("word/_rels/header1.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/image" Target="media/image1.png"/></Relationships>`);
  zip.file("word/media/image1.png", PNG);
  const template = await zip.generateAsync({ type: "nodebuffer" });
  const { docx } = await madeIn({ tables: "grid" }, { formats: ["docx"], change: (own, source) => {
    own.templates.docx = "templates/report.dotx";
    source.set("templates/report.dotx", template);
  } });
  const body = docx.get(PART.docx);
  assert.match(body, /<w:pStyle w:val="berschrift1"\/>/);
  assert.match(body, /<w:pgMar [^>]*w:left="1985"/);
  const headers = [...docx].filter(([name]) => /^word\/header\d+\.xml$/.test(name)).map(([, xml]) => xml).join("");
  assert.match(headers, /Atelier Vorlage/);
  assert.match(docx.get("names"), /word\/media\/.+\.png/);
  assert.match(/<w:style [^>]*w:styleId="berschrift1".*?<\/w:style>/s.exec(docx.get("word/styles.xml"))[0], /<w:caps\/><w:color w:val="7A1F1F"\/>/, "the template's own heading is left as it is");
  assert.match(docx.get("[Content_Types].xml"), /document\.main\+xml/, "a document, no longer a template");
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

test("a refreshed element list keeps what people added beside its element, and a check names what the model changed", { skip: folders.has("model-lists") ? false : "SKILLS_DIR holds no model-lists skill" }, async () => {
  const mounted = [...designMount, ...mountOf("model-lists")];
  const source = `import { readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { modelLists } from "${MOUNT}model-lists/scripts/model-lists.js";
import { sampleElements, sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
const file = "/workspace/Lists.xlsx";
const open = async () => { const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await readFile(file)); return workbook; };
const cellOf = (sheet, text) => { let found = null; sheet.eachRow((row) => row.eachCell((cell) => { if (cell.value === text) found ??= cell; })); return found; };
const refusal = (asked) => modelLists(asked).then(() => null, (error) => error.message);
export default async function () {
  const base = { project: "School", language: "de" };
  await modelLists({ ...base, read: sampleModel(), file });
  const edited = await open();
  const doors = edited.getWorksheet("Türliste");
  const [head, notes] = [cellOf(doors, "Anmerkung").row, cellOf(doors, "Anmerkung").col];
  const [gone, stays] = [cellOf(doors, "T1").row, cellOf(doors, "T2").row];
  doors.getCell(gone, notes).value = "steel frame";
  doors.getCell(stays, notes).value = "EI 30";
  doors.getCell(head, notes + 2).value = "Price";
  doors.getCell(stays, notes + 2).value = { formula: "D" + stays + "*100", result: 90 };
  const width = "D" + stays;
  doors.getCell(width).note = "measured on site";
  doors.getCell(width).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
  const own = edited.addWorksheet("Own");
  own.getCell("A1").value = { formula: "Türliste!" + width + "*2", result: 1.8 };
  own.getCell("A2").value = { formula: "SUM(Türliste!D" + gone + ":D" + stays + ")", result: 1.8 };
  own.getCell("A3").value = { formula: "Türliste!D" + gone, result: 0.9 };
  await writeFile(file, new Uint8Array(await edited.xlsx.writeBuffer()));

  const elements = sampleElements().filter(({ id }) => id !== "T1");
  const kept = elements.find(({ id }) => id === "T2");
  kept.details.width = 1.1;
  elements.push({ ...structuredClone(kept), guid: kept.guid.replace(/.$/, "9"), id: "T9" });
  const check = await modelLists({ ...base, read: sampleModel(elements), before: file });
  await modelLists({ ...base, read: sampleModel(elements), before: file, file });
  const fresh = await open();
  const sheet = fresh.getWorksheet("Türliste");
  const row = cellOf(sheet, "T2").row;
  const again = await modelLists({ ...base, read: sampleModel(elements), before: file });
  const other = sampleElements().map((one) => ({ ...one, guid: one.guid.replace(/^./, "9") }));
  return {
    check: { upToDate: check.upToDate, doors: check.changes.doors },
    sheets: fresh.worksheets.map(({ name }) => name),
    kept: [sheet.getCell(row, notes).value, sheet.getCell(row, cellOf(sheet, "Price").col).value.formula === "D" + row + "*100"],
    marked: [sheet.getCell("D" + row).note, sheet.getCell("D" + row).fill.fgColor?.argb],
    formulas: ["A1", "A2", "A3"].map((at) => fresh.getWorksheet("Own").getCell(at).formula.replaceAll("D" + row, "T2").replaceAll("D" + cellOf(sheet, "T9").row, "T9")),
    removed: Boolean(cellOf(fresh.getWorksheet("Entfallen"), "Anmerkung: steel frame")),
    again: again.upToDate,
    otherModel: await refusal({ ...base, read: sampleModel(other), before: file }),
  };
}`;
  const body = await run("element lists", source, mounted);
  assert.equal(body.status, "ok", body.stderr);
  const { check, sheets, kept, marked, formulas, removed, again, otherModel } = body.value;
  assert.equal(check.upToDate, false);
  assert.deepEqual([check.doors.added.count, check.doors.removed.first, check.doors.changed.first[0].differs], [1, [{ label: "T1" }], [{ column: "Breite (m)", was: 0.9, is: 1.1 }]]);
  assert.deepEqual(sheets, ["Zählung", "Türliste", "Fensterliste", "Raumliste", "Own", "Entfallen"]);
  assert.deepEqual(kept, ["EI 30", true]);
  assert.deepEqual(marked, ["measured on site", "FFFFFF00"], "a comment and a colour on a cell of the model stay with the element");
  assert.deepEqual(formulas, ["Türliste!T2*2", "SUM(Türliste!T2:T9)", "#REF!"], "a formula on a sheet of their own follows the elements");
  assert.ok(removed, "the note of a door that left the model stands on the sheet of what was removed");
  assert.equal(again, true);
  assert.match(otherModel, /another project/);
});

test("a refresh keeps the columns and the language of the workbook, and a door between two rooms is added up nowhere twice", { skip: folders.has("model-lists") ? false : "SKILLS_DIR holds no model-lists skill" }, async () => {
  const source = `import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { modelLists } from "${MOUNT}model-lists/scripts/model-lists.js";
import { sampleElements, sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
const file = "/workspace/Lists.xlsx";
export default async function () {
  const read = sampleModel(sampleElements().map((one) => ({ ...one, properties: { fire: "EI 30" } })));
  await modelLists({ project: "School", language: "de", read, file, columns: { doors: ["width", { title: "Brandschutz", property: "fire" }, { title: "Stempel" }, "id"] } });
  const { upToDate } = await modelLists({ project: "School", read, before: file, file });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile(file));
  const summed = [];
  workbook.getWorksheet("Raumliste").eachRow((row) => row.eachCell((cell, column) => { if (cell.formula) summed.push(column); }));
  return { upToDate, doors: workbook.getWorksheet("Türliste").getRow(4).values.slice(1, 5), summed };
}`;
  const body = await run("a refresh with nothing named", source, [...designMount, ...mountOf("model-lists")]);
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, { upToDate: true, doors: ["Breite (m)", "Brandschutz", "Stempel", "Nr."], summed: [3] });
});

test("rooms come out of walls that do not quite meet, and what is unsure waits for a yes", { skip: folders.has("model-stamps") ? false : "SKILLS_DIR holds no model-stamps skill" }, async () => {
  const source = `import { overview, readRooms, stampChange } from "${MOUNT}model-stamps/scripts/stamps.js";
import { sampleElements, sampleModel } from "${MOUNT}model-stamps/scripts/sample-model.js";
const refusal = (asked) => { try { asked(); return null; } catch (error) { return error.message; } };
const doorNumber = ({ index }) => "D-0" + index;
export default async function () {
  const names = { R1: "Room", R2: "Room", R3: "Corridor" };
  const plan = await readRooms(sampleModel(), { story: 0 });
  const whole = stampChange(plan, { names, shared: ["R3"], doorNumber });
  const elements = sampleElements();
  elements.find(({ id }) => id === "W6").details.endCoordinate.y = 6.64;
  const short = await readRooms(sampleModel(elements), { story: 0 });
  const zones = whole.change.steps[0].params.zonesData.map((zone, index) => ({ guid: "zone" + index, type: "Zone", id: "", details: { name: zone.name, numberStr: zone.numberStr, polygonOutline: zone.geometry.polygonCoordinates } }));
  const stamped = await readRooms(sampleModel([...sampleElements(), ...zones]), { story: 0 });
  return {
    areas: overview(plan).rooms.map(({ area }) => area), leadsTo: overview(plan).rooms.map(({ leadsTo }) => leadsTo),
    numbers: whole.rooms.map(({ key, number }) => [key, number]), doors: whole.change.properties.map(({ value }) => value),
    flats: stampChange(stamped, { names, shared: ["R3"], unitProperty: "Flat/Number" }).change.properties,
    short: { areas: overview(short).rooms.map(({ area }) => area), left: stampChange(short, { names }).left.map(({ key, reason, check }) => [key, reason, check[0].width]), confirmed: stampChange(short, { names, confirmed: ["R1", "R2"] }).left },
    again: { fits: overview(stamped).rooms.map(({ stamps }) => stamps[0].fits), change: stampChange(stamped, { names }).change },
    twice: refusal(() => stampChange(plan, { names, doorNumber: () => "D" })),
  };
}`;
  const body = await run("model stamps", source, mountOf("model-stamps"));
  assert.equal(body.status, "ok", body.stderr);
  const { twice, ...found } = body.value;
  assert.deepEqual(found, {
    areas: [20.25, 21.15, 15.98], leadsTo: [["R3"], ["R3"], ["outside", "R1", "R2"]],
    numbers: [["R1", "01.1"], ["R2", "02.1"], ["R3", "A.1"]], doors: ["D-01", "D-02", "D-03"],
    flats: [{ guid: "zone0", property: "Flat/Number", value: "Top 01" }, { guid: "zone1", property: "Flat/Number", value: "Top 02" }],
    short: { areas: [20.25, 21.15, 15.98], left: [["R1", "to check", 0.06], ["R2", "to check", 0.06]], confirmed: [] },
    again: { fits: [true, true, true], change: {} },
  });
  assert.match(twice, /twice: D\./);
});

test("a wall that came in as an object divides rooms, and a stamp ended by hand is not stretched without a yes", { skip: folders.has("model-stamps") ? false : "SKILLS_DIR holds no model-stamps skill" }, async () => {
  const source = `import { followChange, overview, readRooms } from "${MOUNT}model-stamps/scripts/stamps.js";
import { sampleElements, sampleModel } from "${MOUNT}model-stamps/scripts/sample-model.js";
const read = (elements) => readRooms(sampleModel(elements), { story: 0 });
const corners = [[4.9, 2.1], [5.1, 2.1], [5.1, 6.7], [4.9, 6.7]];
const vertices = [0, 2.8].flatMap((z) => corners.map(([x, y]) => ({ x, y, z })));
const polygons = [[3, 2, 1, 0], [4, 5, 6, 7], ...[0, 1, 2, 3].map((from) => [from, (from + 1) % 4, 4 + (from + 1) % 4, 4 + from])].map((vertexIds) => ({ vertexIds }));
const imported = (ifcType, solid) => ({ guid: "imported", type: "Object", id: "", ifcType, bodies: solid ? [{ vertices, polygons }] : [], details: { origin: { x: 5, y: 4 } } });
const stamp = (corners) => ({ guid: "zone", type: "Zone", id: "", details: { isManual: true, name: "Corridor", numberStr: "1", polygonOutline: corners.map(([x, y]) => ({ x, y })) } });
export default async function () {
  const rest = sampleElements().filter(({ id }) => id !== "W6");
  const areas = async (elements) => { const { rooms, unreadWalls } = overview(await read(elements)); return [rooms.map(({ area }) => area), unreadWalls]; };
  const short = await read([...sampleElements(), stamp([[0.3, 0.3], [5, 0.3], [5, 2], [0.3, 2]])]);
  return {
    wall: await areas([...rest, imported("IfcWall", true)]), chair: await areas([...rest, imported("IfcFurniture", true)]), unread: await areas([...rest, imported("IfcWall", false)]),
    left: followChange(short).left.map(({ key, check }) => [key, check[0].reason]), confirmed: followChange(short, { confirmed: ["R3"] }).rooms.map(({ key }) => key),
  };
}`;
  const body = await run("model stamps imported", source, mountOf("model-stamps"));
  assert.equal(body.status, "ok", body.stderr);
  const { wall, chair, unread, ...stamp } = body.value;
  assert.equal(wall[0].length, 3);
  assert.deepEqual([chair[0].length, unread[0].length, wall[1], unread[1]], [2, 2, [], ["imported"]]);
  assert.deepEqual(stamp, { left: [["R3", "large jump"]], confirmed: ["R3"] });
});

test("a column leaves the area of its room, and stamped rooms follow a wall that has moved", { skip: folders.has("model-stamps") ? false : "SKILLS_DIR holds no model-stamps skill" }, async () => {
  const source = `import { followChange, overview, readRooms, stampChange } from "${MOUNT}model-stamps/scripts/stamps.js";
import { sampleElements, sampleModel } from "${MOUNT}model-stamps/scripts/sample-model.js";
const read = (elements) => readRooms(sampleModel(elements), { story: 0 });
const column = { guid: "column", type: "Column", id: "", details: { origin: { x: 2, y: 4 }, width: 0.4, depth: 0.3, height: 2.8, bottomOffset: 0, axisRotationAngle: 0, circleBased: false, zoneRel: "Boundary" } };
export default async function () {
  const elements = [...sampleElements(), column];
  const { zonesData } = stampChange(await read(elements), { names: { R1: "Room", R2: "Room", R3: "Corridor" } }).change.steps[0].params;
  const zones = zonesData.map(({ name, numberStr, stampPosition, geometry }, index) => ({ guid: "zone" + index, type: "Zone", id: "", details: { isManual: true, name, numberStr, stampPosition, polygonOutline: geometry.polygonCoordinates, holes: geometry.holes ?? [] } }));
  const wall = elements.find(({ id }) => id === "W6").details;
  wall.begCoordinate.x = wall.endCoordinate.x = 6;
  const plan = await read([...elements, ...zones]);
  const { change, rooms, left } = followChange(plan);
  for (const { elementId, geometry } of change.steps[0].params.zonesWithDetails) Object.assign(zones.find(({ guid }) => guid === elementId.guid).details, { polygonOutline: geometry.polygonCoordinates, holes: geometry.holes ?? [] });
  const after = await read([...elements, ...zones]);
  return { rooms, left, command: change.steps[0].command, fits: [plan, after].map((one) => overview(one).rooms.map(({ stamps }) => stamps[0].fits)), again: followChange(after).change };
}`;
  const body = await run("model stamps follow", source, mountOf("model-stamps"));
  assert.equal(body.status, "ok", body.stderr);
  const { rooms, ...found } = body.value;
  assert.deepEqual(rooms.map(({ key, before }) => [key, before]), [["R2", 21.15], ["R1", 20.13]], "the room that shrinks makes way first");
  assert.ok(rooms[0].after < 21.15 && rooms[1].after > 20.13);
  assert.deepEqual(found, { left: [], command: "elements_modify_zones", fits: [[false, false, true], [true, true, true]], again: {} });
});

const NO_BUILD_UPS = { skip: folders.has("build-up-catalogue") ? false : "SKILLS_DIR holds no build-up-catalogue skill" };
const buildUpMount = () => [...mountOf("build-up-catalogue"), ...designMount];

test("the catalogue of build-ups and the model are compared layer by layer, and a correction comes as a new composite", NO_BUILD_UPS, async () => {
  const source = `import { check, correction, elementsOf, overview } from "${MOUNT}build-up-catalogue/scripts/build-ups.js";
import { SAMPLE_ROWS, sampleModel } from "${MOUNT}build-up-catalogue/scripts/sample.js";
export default async function () {
  const found = await check({ read: sampleModel(), rows: SAMPLE_ROWS });
  const { counts, areas } = overview(found);
  const { change, left } = correction(found, { codes: ["AW01", "DE01"] });
  const many = correction(found, { codes: ["AW01"], onto: { AW01: Array.from({ length: 2300 }, (_, index) => "onto-" + index) } });
  const [made] = change.steps[0].params.compositeDataArray;
  return { counts, areas: areas.map(({ code, count, area }) => [code, count, area]), layers: found.findings.find(({ what }) => what === "differs").layers,
    made: [made.name, made.skins.map(({ type, thickness }) => [type, thickness]), made.separators.length], moved: change.sets.map(({ value, guids }) => [value, guids]), walls: elementsOf(found, "AW01"), left, large: [many.change.sets.map(({ guids }) => guids.length), many.left.map(({ count }) => count - elementsOf(found, "AW01").length)] };
}`;
  const body = await run("build-ups compared", source, buildUpMount());
  assert.equal(body.status, "ok", body.stderr);
  const { made, moved, walls, layers, large, ...found } = body.value;
  assert.deepEqual(large, [[500, 500, 500, 500], [300]]);
  assert.deepEqual(found.counts, { differs: 1, missingInCatalogue: 1, withoutMeasure: 1, notApproved: 1 });
  assert.deepEqual(found.areas, [["AW01", 2, 55.75], ["IW01", 1, 12], ["IW03", 1, 8], ["DE01", 1, 96]]);
  assert.deepEqual(layers.map(({ what, layer, catalogue, model }) => [what, layer, catalogue, model]), [["thickness", "Mineral wool", 16, 18]]);
  assert.deepEqual(made, ["AW01 Exterior wall, rendered", [["Other", 0.02], ["Other", 0.16], ["Core", 0.2], ["Other", 0.02]], 5]);
  assert.deepEqual(moved, [[made[0], walls]]);
  assert.deepEqual(found.left, [{ code: "DE01", reason: "no fixed measure", layers: ["Impact sound insulation"] }]);
});

test("a shell is measured by the surface Archicad gives for shells, not by that of a wall", NO_BUILD_UPS, async () => {
  const source = `import { readStructures } from "${MOUNT}build-up-catalogue/scripts/model.js";
import { sampleElements, sampleModel } from "${MOUNT}build-up-catalogue/scripts/sample.js";
export default async function () {
  const [wall, , , , slab] = sampleElements();
  const { elements } = await readStructures(sampleModel({ elements: [wall, { ...slab, type: "Shell", area: 42.5 }] }));
  return elements.map(({ type, area }) => [type, area]);
}`;
  const body = await run("a shell measured", source, buildUpMount());
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, [["Wall", 24.5], ["Shell", 42.5]]);
});

test("a catalogue is read however the office lays it out: units, ranges, dates, layers beside each other, build-ups of build-ups", NO_BUILD_UPS, async () => {
  const source = `import { readCatalogue } from "${MOUNT}build-up-catalogue/scripts/catalogue.js";
const read = async (rows) => { const { entries, unit, unitAssumed } = await readCatalogue({ rows }); return { unit, unitAssumed: Boolean(unitAssumed), entries: entries.map(({ code, name, sum, layers, parts }) => ({ code, name, sum, layers: layers.map(({ name: layer, value }) => [layer, value]), parts: parts?.map(({ code: part }) => part) ?? null })) }; };
export default async function () {
  return {
    rowForEachLayer: await read([["Aufbau-ID", "Bezeichnung", "Nr.", "Material", "Dicke [mm]"], ["AW 01", "Wand", 1, "Putz", "12,5"], ["AW 01", "Wand", 2, "Ziegel", "250"]]),
    blocks: await read([["AW01 Wand"], ["Nr.", "Material", "d [cm]"], [1, "Kies", "5–8"], [2, "Ziegel", "25,0"], [null, "Summe", "33"]]),
    noUnit: await read([["ID", "Dicke", "Material"], ["W01", 270, "Wand"], [null, 20, "Putz"], [null, 250, "Ziegel"]]),
    between: await read([["Code", "Stärke (cm)", "Bezeichnung"], ["AW01", 18, "Holzbau"], [null, 16, "Holzriegel"], [null, 16, "dazw. Mineralwolle"], [null, 2, "Schalung"]]),
    assembly: await read([["Code", "Stärke (cm)", "Bezeichnung"], ["BA04", 20, "Decke"], [null, 20, "Beton"], ["RD02", 10, "Oben"], [null, 10, "XPS"], ["IDE03", 30, "Beides"], [null, 20, "BA04"], [null, 10, "RD02"]]),
  };
}`;
  const body = await run("build-up layouts", source, buildUpMount());
  assert.equal(body.status, "ok", body.stderr);
  const { rowForEachLayer, blocks, noUnit, between, assembly } = body.value;
  const wall = [["Putz", 0.0125], ["Ziegel", 0.25]];
  assert.deepEqual(rowForEachLayer, { unit: "mm", unitAssumed: false, entries: [{ code: "AW 01", name: "Wand", sum: 0.2625, layers: wall, parts: null }] });
  assert.deepEqual(blocks.entries, [{ code: "AW01", name: "Wand", sum: null, layers: [["Kies", null], ["Ziegel", 0.25]], parts: null }], "a range is not a measure");
  assert.deepEqual([noUnit.unit, noUnit.unitAssumed, noUnit.entries[0].sum], ["mm", true, 0.27]);
  assert.equal(between.entries[0].sum, 0.18, "wool between the studs adds no thickness");
  assert.deepEqual([assembly.entries[2].parts, assembly.entries[2].layers], [["BA04", "RD02"], [["Beton", 0.2], ["XPS", 0.1]]]);
});

test("a build-up taken from the model stands in the exported catalogue with its date, and consultants get it without notes", NO_BUILD_UPS, async () => {
  const source = `import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { check, writeCatalogue } from "${MOUNT}build-up-catalogue/scripts/build-ups.js";
import { SAMPLE_ROWS, sampleModel } from "${MOUNT}build-up-catalogue/scripts/sample.js";
const sheetsOf = async (file) => { const book = new ExcelJS.Workbook(); await book.xlsx.load(await readFile(file)); return book.worksheets.map((sheet) => ({ name: sheet.name, text: sheet.getSheetValues().flat().filter((value) => typeof value === "string") })); };
export default async function () {
  const read = sampleModel();
  const found = await check({ read, rows: SAMPLE_ROWS });
  const given = { project: "Sample house", on: "2026-01-31" };
  await writeCatalogue(found, { ...given, file: "/workspace/office.xlsx", take: ["IW03", "AW01"] });
  await writeCatalogue(found, { ...given, file: "/workspace/out.xlsx", audience: "consultants" });
  const again = await check({ read, file: "/workspace/office.xlsx" });
  return { left: again.findings.map(({ what }) => what), history: again.catalogue.history.map(({ on, code }) => [on, code]), office: await sheetsOf("/workspace/office.xlsx"), out: await sheetsOf("/workspace/out.xlsx") };
}`;
  const body = await run("build-ups exported", source, buildUpMount());
  assert.equal(body.status, "ok", body.stderr);
  const { left, history, office, out } = body.value;
  assert.deepEqual([...left].sort(), ["notApproved", "withoutMeasure"]);
  assert.deepEqual([...history].sort(), [["2026-01-31", "AW01"], ["2026-01-31", "IW03"]]);
  assert.deepEqual([office.length, out.length], [3, 1]);
  assert.ok(office[0].text.includes("U 0.17") && !out[0].text.includes("U 0.17"));
});

const NO_TENDER_BRIEF = { skip: folders.has("tender-brief") ? false : "SKILLS_DIR holds no tender-brief skill" };

test("a room programme is added up beside its printed sums, and what does not fit is open", NO_TENDER_BRIEF, async () => {
  const source = `import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import { checked, overview, writeProgramme } from "${MOUNT}tender-brief/scripts/programme.js";
import { areaOf } from "${MOUNT}tender-brief/scripts/numbers.js";
import { SAMPLE } from "${MOUNT}tender-brief/scripts/sample.js";
export default async function () {
  const found = checked(SAMPLE, { today: "2026-01-31" });
  const yard = { no: "3.01", group: "Outside", name: "Yard", area: "200,0", kind: "Outdoor", source: SAMPLE.rooms[0].source };
  await writeProgramme(checked({ ...SAMPLE, rooms: [...SAMPLE.rooms, yard] }, { today: "2026-01-31" }), { file: "/workspace/Raumprogramm.xlsx", project: "Schule", language: "de" });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await readFile("/workspace/Raumprogramm.xlsx"));
  const formulas = [];
  book.worksheets[0].eachRow((row) => row.eachCell(({ value }) => { if (value?.formula) formulas.push([value.formula, value.result]); }));
  const { totals, open } = overview(found);
  const alone = checked({ rooms: [{ name: "Hall", area: "1.250" }] }).open.map(({ what }) => what);
  const printed = checked({
    rooms: [{ name: "Store", group: "In", area: "10", count: null, total: "0" }, { name: "Hall", group: "In", area: "60" }, { name: "Yard", group: "Out", area: "200" }],
    stated: [{ area: "60", groups: ["In"] }],
  }).open.map(({ what }) => what).filter((what) => what !== "noSource");
  return { printed, totals, open: open.map(({ what, difference }) => [what, difference ?? null]), alone, areas: ["63,0", "1.250,50", "1.250", "ca. 20 m²", "15–20", "–"].map((text) => areaOf(text).value), sheets: book.worksheets.map(({ name }) => name), formulas };
}`;
  const body = await run("room programme", source, [...mountOf("tender-brief"), ...designMount]);
  assert.equal(body.status, "ok", body.stderr);
  const { printed, totals, open, alone, areas, sheets, formulas } = body.value;
  assert.deepEqual(printed, ["noCount"], "an empty count is no room, and a total covers the groups it names");
  assert.deepEqual(totals, [{ kind: "NF", area: 1852 }]);
  assert.deepEqual(open, [["range", null], ["sumDiffers", -60], ["past", null]]);
  assert.deepEqual(alone, ["unclearNumber", "noSource"], "one number alone does not say which mark parts the thousands");
  assert.deepEqual(areas, [63, 1250.5, null, 20, null, null]);
  assert.deepEqual(sheets, ["Raumprogramm", "Fristen", "Vorgaben", "Offene Punkte"]);
  assert.deepEqual(formulas.map(([, result]) => result), [602, 504, 98, 1250, 1250, 200, 200, 1852, 200], "a group of one kind keeps its sum beside groups of another");
});

const detailReview = { skip: folders.has("detail-review") ? false : "SKILLS_DIR holds no detail-review skill" };
const DETAIL = `import { cutThrough, overview, readDetail, thicknessNamed } from "${MOUNT}detail-review/scripts/detail.js";
import { measured } from "${MOUNT}detail-review/scripts/check.js";
import { notesInArchicad, notesInDxf, notesOnPage } from "${MOUNT}detail-review/scripts/notes.js";
import { changedInPlace, stretched, variantBeside, variantDxf } from "${MOUNT}detail-review/scripts/variant.js";
import { sampleArchicad } from "${MOUNT}detail-review/scripts/archicad.js";
import { sampleDxf, samplePdf, sampleShapes } from "${MOUNT}detail-review/scripts/sample-detail.js";
const layers = (detail) => overview(detail).parts.map(({ thickness, labels }) => [thickness.mm, labels[0]?.names ?? null]);
const ROLE = { Concrete: "structure", Insulation: "insulation", Membrane: "membrane", Gravel: "covering", Metal: "metal" };
const check = (detail, options = {}) => measured(detail, { roles: Object.fromEntries(detail.parts.map(({ key, layer }) => [key, ROLE[layer]])), inside: [900, -150], outside: [900, 700], ...options });
const refusal = async (asked) => { try { await asked(); return null; } catch (error) { return error.message; } };
`;

test("a detail reads the same from a DXF in any unit, a plotted PDF and a window of the open model", detailReview, async () => {
  const source = `${DETAIL}
export default async function () {
  const sheet = sampleShapes();
  sheet.areas.push(...sheet.areas.map(({ corners, ...one }) => ({ ...one, corners: corners.map(([x, y]) => [x + 5000, y]) })));
  return {
    layers: await Promise.all([
      readDetail({ file: sampleDxf() }), readDetail({ file: sampleDxf({ units: 6, scale: 0.001 }) }), readDetail({ file: sampleDxf({ units: null, scale: 0.1 }) }),
      readDetail({ file: await samplePdf() }), readDetail({ read: sampleArchicad(), drawing: "D-04" }),
    ].map(async (detail) => layers(await detail))),
    cut: cutThrough(await readDetail({ file: sampleDxf() }), [500, 600], [500, -50]).map(({ mm }) => mm),
    doubt: overview(await readDetail({ file: await samplePdf(), scale: 20 })).doubt, drawings: overview(await readDetail({ file: sampleDxf({ shapes: sheet }) })).drawings.length,
    named: ["Dämmung 18 cm", "d = 0,18 m", "2 x 8 cm", "10+8 cm", "1.250 mm", "EPS λ=0,035 e = 60 cm", "Anker M12", "24/48 mm", "mind. 15 cm"].map((text) => thicknessNamed(text)?.mm ?? null),
    refused: [await refusal(() => readDetail({ file: sampleDxf({ units: null, shapes: { ...sampleShapes(), labels: [] } }) })), await refusal(() => readDetail({ file: new TextEncoder().encode("AC1032 binary") })), await refusal(() => readDetail({ read: sampleArchicad({ names: [["D-04", "Attika"], ["D-04b", "Attika"]] }), drawing: "Attika" }))],
  };
}`;
  const body = await run("detail review reads", source, mountOf("detail-review"));
  assert.equal(body.status, "ok", body.stderr);
  const { layers, refused, doubt, ...found } = body.value;
  for (const one of layers) assert.deepEqual(one, [[2, 2], [220, 220], [160, 160], [10, null], [50, 50], [180, 180]]);
  assert.deepEqual(found, { cut: [50, 10, 180, 220], drawings: 2, named: [180, 180, 160, 180, 1250, null, null, null, null] });
  assert.match(doubt, /5 of 5 labels name 0\.5 times/);
  assert.match(refused[0], /does not say its unit/);
  assert.match(refused[1], /DWG/);
  assert.match(refused[2], /several drawings/);
});

test("what is measured in a detail is what one measures by hand, and a limit needs its source", detailReview, async () => {
  const source = `${DETAIL}
export default async function () {
  const plain = await readDetail({ file: sampleDxf() });
  const wrapped = sampleShapes();
  wrapped.areas.push({ layer: "Insulation", fill: "INSUL", corners: [[1690, 400], [1800, 400], [1800, 800], [1690, 800]] }, { layer: "Insulation", fill: "INSUL", corners: [[1690, 800], [2160, 800], [2160, 860], [1690, 860]] });
  wrapped.areas[5].corners = wrapped.areas[5].corners.map(([x, y]) => [x, y + 60]);
  const torn = sampleShapes();
  torn.areas[2].corners = [[0, 436], [1000, 416], [1000, 426], [0, 446]];
  torn.areas.push({ layer: "Membrane", fill: "SOLID", corners: [[1012, 406], [1800, 406], [1800, 600], [1790, 600], [1790, 416], [1012, 416]] });
  torn.labels[2].text = "Dämmung 20 cm";
  const heat = (findings) => findings.filter(({ kind }) => kind === "heat").map(({ insulation, usual }) => [insulation, usual]);
  const found = check(await readDetail({ file: sampleDxf({ shapes: torn, dimensions: [{ from: [100, 220], to: [100, 400], written: "20" }] }) }));
  return {
    upstand: check(plain, { limits: { upstand: { min: 150, source: "Sample source" } } }).filter(({ kind }) => kind === "upstand").map(({ mm, short, source }) => [mm, short, source]),
    heat: [heat(check(plain)), heat(check(await readDetail({ file: sampleDxf({ shapes: wrapped }) })))],
    torn: ["upstand", "gap", "slope", "label", "dimension"].map((kind) => found.filter((one) => one.kind === kind).map(({ mm, percent, named }) => percent ?? (named ? [named, mm] : mm))),
    refused: [await refusal(() => check(plain, { limits: { upstand: { min: 150 } } })), await refusal(() => check(plain, { inside: [900, 100] }))],
  };
}`;
  const body = await run("detail review measures", source, mountOf("detail-review"));
  assert.equal(body.status, "ok", body.stderr);
  const { refused, heat, ...found } = body.value;
  assert.deepEqual(found, { upstand: [[120, 30, "Sample source"]], torn: [[140], [12], [0, 2], [[50, 10], [200, 180]], [180]] });
  assert.deepEqual(heat[0], [[0, 180]]);
  assert.ok(Math.abs(heat[1][0][0] - 60) <= 6, `the insulation over the parapet is 60 mm, found ${heat[1][0][0]}`);
  assert.match(refused[0], /without a source/);
  assert.match(refused[1], /lies in P2/);
});

test("notes and variants go into the drawing, and nothing that was drawn is lost", detailReview, async () => {
  const source = `${DETAIL}
const notes = [
  { at: [1800, 650], topic: "physics", text: "No insulation on the inner side. Is that meant?", question: true },
  { at: [1790, 580], topic: "sealing", text: "Check the upstand.", source: "Sample source" }, { at: [1790, 575], topic: "sealing", text: "And its fixing.", source: "Sample source" },
];
export default async function () {
  const bytes = sampleDxf();
  const detail = await readDetail({ file: bytes });
  const noted = notesInDxf(bytes, detail, notes, { layer: "Notes" });
  const again = await readDetail({ file: noted.bytes });
  const wider = { through: [900, 310], direction: [0, 1], by: 20 };
  const thicker = stretched(detail, wider);
  const label = thicker.labelsToChange[0].note;
  const variant = await readDetail({ file: variantDxf(bytes, detail, thicker, { [label]: "Dämmung 20 cm" }) });
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const grown = stretched(model, wider);
  const page = await readDetail({ file: await samplePdf() });
  const placed = notesInArchicad(model, notes, { note: "Sets notes." });
  const circles = placed.change.steps[0].params.circlesData.map(({ origin }) => [origin.x, origin.y]);
  return {
    circles: again.lines.filter(({ closed }) => closed).length, layers: layers(again).length, twice: notesInDxf(noted.bytes, again, notes, { layer: "Notes" }).already.length,
    numbers: noted.placed.map(({ number, text }) => [number, text[0]]), apart: Math.min(...circles.flatMap((a, index) => circles.slice(index + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))) > placed.change.steps[0].params.circlesData[0].radius * 2,
    items: notesOnPage(page, [{ ...notes[1], at: [1990, 1280], subject: "Upstand" }]).items,
    variant: layers(variant).at(-1), box: variant.box, opens: [thicker.opens, thicker.overlaps, thicker.turned],
    only: stretched(detail, { ...wider, parts: [detail.parts.at(-1).key] }).overlaps.length > 0,
    commands: [placed.change, variantBeside(model, grown, { note: "Draws a variant.", title: "B" }).change, changedInPlace(model, grown, { note: "Changes the detail." }).change].map(({ steps }) => steps.map(({ command }) => command)),
    refused: await refusal(() => notesInDxf(bytes, detail, [{ at: [0, 0], topic: "fire", text: "Too thin." }], { layer: "Notes" })),
  };
}`;
  const body = await run("detail review draws", source, mountOf("detail-review"));
  assert.equal(body.status, "ok", body.stderr);
  const { refused, items, ...found } = body.value;
  assert.deepEqual(found, {
    circles: 3, layers: 6, twice: 3, numbers: [[1, "N"], [2, "C"], [3, "A"]], apart: true,
    variant: [200, 200], box: [0, -300, 2200, 822], opens: [[], [], []], only: true,
    commands: [["elements_create_circles", "elements_create_line_elements", "elements_create_texts"], ["elements_create_hatches", "elements_create_labels", "elements_create_texts"], ["elements_modify_hatches", "elements_modify_labels"]],
  });
  const [{ x, y, ...item }] = items;
  assert.deepEqual(item, { page: 1, shape: "point", kind: "defect", finding: "deviation", body: "Check the upstand.", basis: "Sample source", subject: "Upstand" });
  assert.ok(Math.abs(x - 1990 / 2970.4) < 0.001 && Math.abs(y - (1 - 1280 / 2099)) < 0.001);
  assert.match(refused, /names no source/);
});

const detailReturns = { skip: folders.has("detail-returns") ? false : "SKILLS_DIR holds no detail-returns skill" };
const RETURN = `${DETAIL}
import { listed, readReturn } from "${MOUNT}detail-returns/scripts/compare.js";
import { conflicts, inArchicad, inDxf, takenOver } from "${MOUNT}detail-returns/scripts/takeover.js";
import { changedShapes, markup } from "${MOUNT}detail-returns/scripts/sample-return.js";
const moved = (shapes, dx, dy, size = 1) => { const go = ([x, y]) => [x * size + dx, y * size + dy]; return { areas: shapes.areas.map((one) => ({ ...one, corners: one.corners.map(go) })), labels: shapes.labels.map((one) => ({ ...one, at: go(one.at), tip: go(one.tip) })), title: { ...shapes.title, at: go(shapes.title.at) } }; };
const brief = ({ changes }) => changes.map(({ kind, was, label, before, after, by, way, goesAlong = [], reaches }) => [kind, was ?? label, before ?? null, after ?? null, by ?? null, way ?? null, goesAlong.length, reaches?.up ?? 0].join(" | "));
`;

test("every change of a return is found once, wherever the drawing stands and however it was sent", detailReturns, async () => {
  const source = `${RETURN}
export default async function () {
  const mine = await readDetail({ file: sampleDxf() });
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const plot = await readDetail({ file: await samplePdf() });
  const shapes = changedShapes();
  const found = [[mine, sampleDxf({ shapes })], [mine, sampleDxf({ shapes: moved(shapes, 10000, -333) })], [mine, sampleDxf({ shapes, units: 6, scale: 0.001 })], [model, await samplePdf({ shapes, edit: markup })], [plot, await samplePdf({ shapes })]];
  const several = async (insulation, gravel, facade, top) => {
    const up = { 400: insulation, 410: insulation, 460: insulation + gravel, 800: top, 802: top };
    const areas = sampleShapes().areas.map((one) => ({ ...one, corners: one.corners.map(([x, y]) => [x === 2160 ? x + facade : x, y + (up[y] ?? 0)]) }));
    const { changes } = listed(await readReturn(mine, { file: sampleDxf({ shapes: moved({ ...sampleShapes(), areas }, 5000, 1200) }) }));
    return changes.flatMap((one) => [one, ...(one.goesAlong ?? [])]).filter(({ after }) => after).map(({ label, before, after }) => [label.split(" ")[0], after - before].join(" ")).sort();
  };
  const marked = listed(await readReturn(plot, { file: await samplePdf({ edit: markup }) }));
  return {
    lists: await Promise.all(found.map(async ([own, file]) => brief(listed(await readReturn(own, { file }))))),
    several: [await several(20, 0, 40, 0), await several(-10, -10, 30, 10), await several(0, -30, 0, -30)],
    same: [brief(listed(await readReturn(mine, { file: sampleDxf() }))), marked.changes], marks: marked.marks.map(({ did, says, by, date, onWords, near }) => [did, says, by, date, onWords ?? null, near.length]),
    refused: [await refusal(() => readReturn(mine, { file: sampleDxf({ shapes: moved(sampleShapes(), 0, 0, 2) }) })), await refusal(() => readReturn(mine, { file: sampleDxf({ shapes: { areas: [{ layer: "A", fill: "X", corners: [[0, 0], [77, 0], [77, 31], [0, 31]] }], labels: [], title: null } }) }))],
  };
}`;
  const body = await run("detail returns reads", source, mountOf("detail-returns"));
  assert.equal(body.status, "ok", body.stderr);
  const { lists, several, same, marks, refused } = body.value;
  const expected = ["layer | Dämmung 18 cm | 180 | 200 | 20 | up | 2 | 0", "outline | Stahlbeton 22 cm |  |  | 50 | up | 2 | 50", "text | changed | Stahlbeton 22 cm | Stahlbeton 22 cm C30/37 |  |  | 0 | 0", "text | new |  | Blech 2 mm, gekantet |  |  | 0 | 0"];
  for (const one of lists) assert.deepEqual(one, expected);
  assert.deepEqual(several, [["Dämmung 20", "WDVS 40"], ["Dämmung -10", "Kies -10", "WDVS 30"], ["Kies -30"]]);
  assert.deepEqual(same, [[], []]);
  assert.deepEqual(marks, [["strikeout", "Stahlbeton 25 cm", "Statik", "2026-03-02", "Stahlbeton 22 cm", 0], ["freetext", "Dübel M12 statt M10", "Statik", "2026-03-02", null, 1], ["polygon", "", "Statik", "2026-03-02", null, 3]]);
  assert.match(refused[0], /name 0\.5 times what is drawn/);
  assert.match(refused[1], /hardly meet/);
});

test("only the chosen changes are taken over, and what they contradict is named", detailReturns, async () => {
  const source = `${RETURN}
export default async function () {
  const bytes = sampleDxf();
  const mine = await readDetail({ file: bytes });
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const back = sampleDxf({ shapes: changedShapes() });
  const found = await readReturn(mine, { file: back });
  const keys = found.changes.map(({ key }) => key);
  const left = async (taken) => brief(listed(await readReturn(await readDetail({ file: inDxf(bytes, mine, taken).bytes }), { file: back }))).map((one) => one.split(" | ").slice(0, 2).join(" "));
  const gravel = sampleShapes();
  gravel.areas[3].corners = gravel.areas[3].corners.map(([x, y]) => [x, y > 430 ? y + 30 : y]);
  const higher = await readReturn(mine, { file: sampleDxf({ shapes: gravel }) });
  const swap = sampleShapes();
  swap.areas.splice(4, 1);
  swap.areas.push({ layer: "Insulation", fill: "INSUL", corners: [[1700, 460], [1790, 460], [1790, 800], [1700, 800]] });
  const swapped = await readReturn(model, { file: sampleDxf({ shapes: swap }) });
  const same = await readReturn(mine, { file: sampleDxf({ shapes: swap }) });
  const chamfer = sampleShapes();
  chamfer.areas[0].corners = [[0, 0], [1800, 0], [1800, -300], [2000, -300], [2000, 800], [1800, 800], [1800, 300], [1700, 220], [0, 220]];
  const inModel = await readReturn(model, { file: back });
  const card = inArchicad(model, takenOver(model, inModel, { changes: inModel.changes.map(({ key }) => key) }), { note: "Takes the return over." }).change.steps;
  const roles = Object.fromEntries(mine.parts.map(({ key, layer }) => [key, ROLE[layer]]));
  const onlyLayer = sampleShapes();
  onlyLayer.areas[1].corners = changedShapes().areas[1].corners;
  const ran = takenOver(mine, await readReturn(mine, { file: sampleDxf({ shapes: onlyLayer }) }), { changes: ["C1"] });
  return {
    none: takenOver(mine, found, {}).moves.size, one: await left(takenOver(mine, found, { changes: ["C1"] })), all: await left(takenOver(mine, found, { changes: keys })),
    conflict: conflicts(mine, takenOver(mine, higher, { changes: ["C1"] }), { roles, limits: { upstand: { min: 150, source: "Sample source" } } }).map(({ kind, before, mm, short, text }) => [kind, before ?? text, mm, short ?? null]),
    ran: [ran.overlaps.length > 0, ran.labelsToChange.map(({ says, drawnNow }) => [says, drawnNow])],
    card: card.map(({ command, params }) => [command, Object.values(params).at(-1).length]), created: card.find(({ command }) => command === "elements_create_labels").params.labelsData.map(({ text, style, layerIndex }) => [text, style.height, layerIndex]),
    parts: [brief(listed(same)).map((one) => one.split(" | ").slice(0, 2).join(" ")), swapped.notFound.inReturn.map(({ label }) => label)],
    reshaped: inArchicad(model, takenOver(model, await readReturn(model, { file: sampleDxf({ shapes: chamfer }) }), { changes: ["C1"] }), { note: "x" }).change.steps[0].params.hatchesWithDetails[0].coordinates.length,
    refused: [await refusal(() => takenOver(mine, found, { changes: ["C9"] })), await refusal(async () => inDxf(bytes, mine, takenOver(mine, await readReturn(mine, { file: sampleDxf({ shapes: chamfer }) }), { changes: ["C1"] })))],
  };
}`;
  const body = await run("detail returns takes over", source, mountOf("detail-returns"));
  assert.equal(body.status, "ok", body.stderr);
  const { refused, ...found } = body.value;
  assert.deepEqual(found, {
    none: 0, one: ["outline Stahlbeton 22 cm", "text changed", "text new"], all: [], conflict: [["upstand", 120, 90, 60], ["label", "Kies 5 cm", 80, null]], ran: [true, [["Dämmung 18 cm", 200]]],
    card: [["elements_modify_hatches", 6], ["elements_modify_labels", 5], ["elements_create_labels", 1]], created: [["Blech 2 mm, gekantet", 2.5, 1]],
    parts: [["part gone", "part new"], ["WDVS 16 cm"]], reshaped: 9,
  });
  assert.match(refused[0], /no change C9/);
  assert.match(refused[1], /other corners than before/);
});

test("what goes into a detail window takes its scale and only pens that Archicad draws with", detailReview, async () => {
  const source = `${DETAIL}
export default async function () {
  const heights = await Promise.all([10, 100].map(async (scale) => {
    const detail = await readDetail({ read: sampleArchicad({ scale }), drawing: "D-04" });
    return [detail.window.scale, notesInArchicad(detail, [{ at: [900, 310], topic: "physics", text: "Check.", source: "Model" }], { note: "Note." }).change.steps.at(-1).params.textsData[0].height > 0];
  }));
  const detail = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const { steps } = variantBeside(detail, stretched(detail, { through: [900, 310], direction: [0, 1], by: 20 }), { note: "Variant.", title: "Variant B" }).change;
  return { heights, given: detail.parts.map(({ raw }) => raw.fillPenIndex), drawn: steps[0].params.hatchesData.filter((one) => "fillPenIndex" in one).length };
}`;
  const body = await run("detail review window", source, mountOf("detail-review"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value.heights, [[10, true], [100, true]]);
  assert.ok(body.value.given.every((pen) => pen === 0));
  assert.equal(body.value.drawn, 0);
});

const detailMatch = { skip: folders.has("detail-model-match") ? false : "SKILLS_DIR holds no detail-model-match skill" };
const MATCH = `${DETAIL}
import { listed, matched } from "${MOUNT}detail-model-match/scripts/match.js";
import { matchAll } from "${MOUNT}detail-model-match/scripts/all.js";
import { detailAsModel, detailChange, modelChange, sameBuildUp } from "${MOUNT}detail-model-match/scripts/adjust.js";
import { sampleModel } from "${MOUNT}detail-model-match/scripts/sample-model.js";
const box = (left, low, right, high) => [[left, low], [right, low], [right, high], [left, high]];
const built = ({ facade = 160, right = 0, top = 800, slab = 220, layers = [["Gravel", 50], ["Membrane", 10], ["Insulation", 180]] } = {}) => [
  { type: "Slab", id: "1", material: "Concrete", corners: box(-4000, 220 - slab, 2000, 220) },
  { type: "Wall", id: "2", material: "Concrete", corners: box(1800 + right, 220, 2000 + right, top) },
  { type: "Wall", id: "3", material: "Concrete", corners: box(1800 + right, -2500, 2000 + right, 220 - slab) },
  { type: "Wall", id: "4", material: "Insulation", corners: box(2000 + right, -2500, 2000 + right + facade, top) },
  { type: "Slab", id: "5", layers, corners: box(-4000, 220, 1800, 220 + layers.reduce((sum, [, mm]) => sum + mm, 0)) },
];
const brief = ({ findings }) => findings.map(({ kind, label, detail, model, differs, axis, goesAlong = [], propose }) => [kind, label, detail ?? null, model ?? null, differs, axis ? axis.detail + ":" + axis.model : null, goesAlong.length, propose.side].join(" | "));
const seen = async (options) => { const read = sampleModel(options); return brief(await matched(read, await readDetail({ read, drawing: "D-04" }))); };`;

test("a detail is measured against the model it was cut from, in either version and wherever it lies in its window", detailMatch, async () => {
  const source = `${MATCH}
export default async function () {
  const shapes = sampleShapes();
  const go = ([x, y]) => [x + 5000, y - 700];
  const moved = { ...shapes, areas: shapes.areas.map((one) => ({ ...one, corners: one.corners.map(go) })), labels: shapes.labels.map((one) => ({ ...one, at: go(one.at), tip: go(one.tip) })) };
  const several = async ([insulation, gravel, facade, slab, top], modern) => (await seen({ modern, solids: built({ facade, slab, top, layers: [["Gravel", 50 + gravel], ["Membrane", 10], ["Insulation", 180 + insulation]] }) })).map((one) => one.split(" | ")).map(([kind, label, , , differs]) => [kind, label.split(" ")[0], differs].join(" ")).sort();
  const refused = async (work) => { try { await work(); return null; } catch (error) { return error.message.split(",")[0].split(":")[0]; } };
  const air = { layer: "Air", fill: "Air", corners: box(-300, -300, 1800, 0) };
  const rooms = async (tell = brief) => { const read = sampleModel({ solids: [...built(), { type: "Zone", id: "Z", material: "Air", corners: box(-4000, -2500, 1800, 0) }], details: [["D-04", "Attika", { ...shapes, areas: [...shapes.areas, air] }]] }); return tell(await matched(read, await readDetail({ read, drawing: "D-04" }))); };
  return {
    fits: await seen({ solids: built() }),
    fitsAsOneBody: await seen({ solids: built(), modern: false }),
    fitsAsOneLayer: await seen({ solids: built({ layers: [["Insulation", 240]] }) }),
    differs: await seen(), differsAsOneBody: await seen({ modern: false }), differsWhereMoved: await seen({ details: [["D-04", "Attika", moved]] }),
    facade: await seen({ solids: built({ facade: 140 }) }), shifted: await seen({ solids: built({ right: 20 }) }),
    opposite: await seen({ solids: built({ top: 780, layers: [["Gravel", 50], ["Membrane", 10], ["Insulation", 200]] }) }),
    several: await Promise.all([[10, 0, 160, 220, 800], [-10, -40, 120, 220, 800], [0, -20, 160, 240, 780], [-20, 0, 160, 200, 830]].flatMap((change) => [true, false].map((modern) => several(change, modern)))),
    withRoom: await rooms(), laid: (await rooms(listed)).laid.from,
    unmarked: await refused(() => seen({ marked: false })),
    elsewhere: await refused(() => seen({ solids: [{ type: "Wall", id: "1", material: "Concrete", corners: box(-90, 600, -60, 700) }] })),
  };
}`;
  const body = await run("detail model match measures", source, mountOf("detail-model-match"));
  assert.equal(body.status, "ok", body.stderr);
  const { value: result } = body;
  const differs = ["thickness | Dämmung 18 cm | 180 | 160 | -20 |  | 1 | model", "edge | Stahlbeton 22 cm |  |  | -50 |  | 1 | detail"];
  assert.deepEqual([result.fits, result.fitsAsOneBody, result.fitsAsOneLayer], [[], [], []]);
  assert.deepEqual([result.differs, result.differsAsOneBody, result.differsWhereMoved], [differs, differs, differs]);
  assert.deepEqual([result.withRoom, result.laid], [[], "marker"], "the fill of a room is no layer, and a detail lies where its marker cut it out");
  assert.deepEqual(result.facade, ["thickness | WDVS 16 cm | 160 | 140 | -20 | 260:240 | 0 | model"]);
  assert.deepEqual(result.shifted, ["position | Stahlbeton 22 cm |  |  | 20 | 100:120 | 1 | detail"]);
  assert.deepEqual(result.opposite, ["thickness | Dämmung 18 cm | 180 | 200 | 20 |  | 2 | model", "edge | Stahlbeton 22 cm |  |  | -20 |  | 1 | detail"]);
  const several = [["thickness Dämmung 10"], ["thickness Dämmung -10", "thickness Kies -40", "thickness WDVS -40"], ["edge Stahlbeton -20", "thickness Kies -20", "thickness Stahlbeton 20"], ["edge Stahlbeton 30", "thickness Dämmung -20", "thickness Stahlbeton -20"]];
  assert.deepEqual(result.several, several.flatMap((one) => [one, one]));
  assert.match(result.unmarked, /^No marker leads to D-04 Attika/);
  assert.match(result.elsewhere, /^The detail and the model do not lie on each other/);
});

test("an outdated detail does not count, a twin is asked about, and either side is brought in line", detailMatch, async () => {
  const source = `${MATCH}
export default async function () {
  const same = sampleShapes();
  const read = sampleModel({ details: [["D-04", "Attika", same], ["D-05", "Attika alt", same], ["D-06", "Sockel", same], ["D-06b", "Sockel", same]] });
  const all = await matchAll(read);
  const alsoOld = await matchAll(read, { only: ["D-05"] });
  let detail = await readDetail({ read, drawing: "D-04" });
  let found = await matched(read, detail);
  const guids = await sameBuildUp(read, found, "D1");
  const model = modelChange(found, "D1", { guids, name: "Roof 23", note: "Thicker insulation." }).change;
  const large = modelChange(found, "D1", { guids: Array.from({ length: 2300 }, (_, index) => "roof-" + index), name: "Roof 23", note: "Thicker insulation." });
  const wall = modelChange(found, "D2", { note: "Higher parapet." }).change.steps[0].params.wallsWithDetails[0];
  const first = detailAsModel(detail, found, "D1");
  const redrawn = detailChange(detail, first, { note: "As built." }).change.steps.map(({ command }) => command);
  while (found.findings.length) { detail = detailAsModel(detail, found, found.findings[0].key).detail; found = await matched(read, detail); }
  return {
    differ: all.differ.map((one) => one.detail), outdated: all.outdated, ask: all.ask.map((one) => one.detail), alsoOld: alsoOld.differ.map((one) => one.detail),
    skins: model.steps[0].params.compositeDataArray[0].skins.map(({ thickness, type }) => [thickness, type]), sets: model.sets.map(({ value, guids: own }) => [value, own.length]), large: [large.change.sets.map(({ guids: own }) => own.length), large.left.map(({ count }) => count)], height: wall.height,
    words: first.labelsToChange.map(({ text }) => text), apart: [first.opens.length, first.overlaps.length], redrawn, left: listed(found).findings, shiftedByThem: found.shiftedByThem.map(({ label, differs, way }) => [label, differs, way]),
  };
}`;
  const body = await run("detail model match adjusts", source, mountOf("detail-model-match"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, {
    differ: ["D-04 Attika"], outdated: [{ detail: "D-05 Attika alt", why: 'named "alt"' }], ask: ["D-06 Sockel", "D-06b Sockel"], alsoOld: ["D-05 Attika alt"],
    skins: [[0.05, "Other"], [0.18, "Core"]], sets: [["Roof 23", 1]], large: [[500, 500, 500, 500], [300]], height: 0.58,
    words: ["Dämmung 18 cm"], apart: [0, 0], redrawn: ["elements_modify_hatches", "elements_modify_labels"], left: [], shiftedByThem: [["Kies 5 cm", 10, "down"]],
  });
});

test("a room from the office's favorites hangs its openings on its own walls, and one that does not fit is refused", { skip: folders.has("office-rooms") ? false : "SKILLS_DIR holds no office-rooms skill" }, async () => {
  const source = `import { roomSteps } from "${MOUNT}office-rooms/scripts/room.js";
export default async function () {
  const room = { story: 0, width: 9, depth: 7.5, height: 3.2, walls: { sides: "Partition", window: "Outside", corridor: "Inside" }, zone: { favorite: "Teaching", name: "Classroom", number: 1 } };
  const windows = (count) => [{ type: "window", wall: "window", favorite: "Window", width: 2.2, height: 1.8, sill: 0.9, count }];
  const sides = ["south", "east", "north", "west"].map((windowSide) => roomSteps({ ...room, windowSide, openings: windows(3) }).steps);
  let refused = null;
  try { roomSteps({ ...room, openings: windows(5) }); } catch (error) { refused = error.message; }
  return { sides, refused };
}`;
  const body = await run("office rooms", source, mountOf("office-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  const outward = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  body.value.sides.forEach(([walls, windows], facing) => {
    const { wallsData } = walls.params;
    for (const { ownerWallId, centerOffset } of windows.params.windowsData) {
      const wall = wallsData[Number(/elements\[(\d)\]/.exec(ownerWallId.resultOf.path)[1])];
      const [dx, dy] = [wall.endCoordinate.x - wall.begCoordinate.x, wall.endCoordinate.y - wall.begCoordinate.y];
      const length = Math.hypot(dx, dy);
      assert.equal(wall.favoriteName, "Outside");
      assert.equal(wall.offset, 0, "an offset kept in the favorite would move the wall off the clear measure");
      assert.deepEqual([Math.round(dy / length) + 0, Math.round(-dx / length) + 0], outward[facing], "the window wall faces the side asked for");
      assert.ok(centerOffset > 1.1 && centerOffset < length - 1.1);
    }
  });
  assert.match(body.value.refused, /does not fit/);
});

const programme = { skip: folders.has("programme-rooms") ? false : "SKILLS_DIR holds no programme-rooms skill" };

test("the way an office builds a kind of room is read from its model, and what another model lacks is named", programme, async () => {
  const source = `import { officeRecipes } from "${MOUNT}programme-rooms/scripts/office-recipes.js";
import { inThisModel } from "${MOUNT}programme-rooms/scripts/components.js";
import { sampleElements, sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
const favoritesToo = (read) => async (input) => (input.name === "favorites_get_favorites_by_type" ? { answer: { favorites: [] } } : read(input));
export default async function () {
  const rooms = sampleElements();
  const [classroom, corridor] = rooms.filter(({ type }) => type === "Zone");
  classroom.details.name = "Classroom 1";
  const { recipes } = await officeRecipes(sampleModel(rooms), { kinds: { Corridor: "Way" } });
  const other = { Classroom: { ...recipes.Classroom, walls: { ...recipes.Classroom.walls, sides: { composite: "Timber frame" } } } };
  return { recipes, ready: (await inThisModel(favoritesToo(sampleModel()), recipes)), missing: (await inThisModel(favoritesToo(sampleModel()), other)).missing };
}`;
  const body = await run("office recipes", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  const { recipes, ready, missing } = body.value;
  assert.deepEqual(Object.keys(recipes), ["Classroom", "Way"], "a number at the end is no kind, and a name the office gives counts");
  const { width, depth, walls, openings } = recipes.Classroom;
  assert.deepEqual([width, depth], [11.2, 5.5]);
  assert.deepEqual([walls.window.thickness, walls.corridor.thickness], [0.4, 0.2], "the windows stand in the outer wall, the doors in the inner one");
  assert.deepEqual(openings.map(({ type, wall, part, count }) => [type, wall, part, count]), [["window", "window", "Window 2", 3], ["door", "corridor", "Door 1", 1]]);
  assert.deepEqual(ready.missing, []);
  assert.equal(ready.recipes.Classroom.walls.window.drawnAs.structureType, "Basic");
  assert.deepEqual(missing, [{ recipe: "Classroom", kind: "composite", name: "Timber frame" }]);
});

test("every room of a programme is drawn to its area, apart from the others and with its openings in its own walls", programme, async () => {
  const source = `import { programmeRooms } from "${MOUNT}programme-rooms/scripts/programme-rooms.js";
const as = (favorite) => ({ favorite, drawnAs: { favoriteName: favorite } });
const recipe = {
  width: 9, depth: 7, height: 3, walls: { window: as("Outside"), corridor: as("Inside"), sides: as("Partition") }, zone: as("Teaching"),
  openings: [{ type: "window", wall: "window", width: 2.2, height: 1.8, sill: 0.9, count: 3, ...as("Window") }, { type: "door", wall: "corridor", width: 1, height: 2.1, ...as("Door") }],
};
const rooms = [
  { no: "1", group: "A", name: "Class", count: 60, area: 63 }, { no: "2", group: "B", name: "Office", count: 1, area: 10 }, { no: "3", group: "B", name: "Hall", count: 1, area: 250 },
  { no: "4", group: "B", name: "Lavatory", count: 1, area: null }, { no: "5", group: "B", name: "Store", count: null, area: 8 }, { no: "6", group: "B", name: "Den", count: 1, area: 20, recipe: "Den" }, { no: "7", group: "B", name: "Low", count: 1, area: 20, height: 2 },
  { no: "8", group: "B", name: "Terrace", count: 1, area: 20 },
];
export default async function () {
  return ["south", "east"].map((windowSide) => programmeRooms({ rooms, recipes: { Class: recipe, Terrace: { ...recipe, walls: {}, openings: [] } }, fallback: "Class", story: 0, origin: [5, 5], windowSide }));
}`;
  const body = await run("programme rooms", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  for (const { changes, rooms, left, box } of body.value) {
    assert.deepEqual(changes.map(({ steps }) => steps[3].params.zonesData.length), [50, 12], "Archicad has too little time to rehearse more at once");
    assert.deepEqual(left.map(({ no, why }) => [no, /ends 2.7 m/.test(why) ? "tooLow" : why]), [["4", "noArea"], ["5", "noCount"], ["6", "noRecipe"], ["7", "tooLow"], ["8", "noWalls"]]);
    assert.ok(rooms.every(({ area, wanted }) => area >= wanted - 1e-6 && area < wanted * 1.02), "never smaller than the programme asks");
    const boxes = changes.flatMap(({ steps }) => steps[3].params.zonesData).map(({ geometry }) => geometry.polygonCoordinates).map(([from, , to]) => [from.x, from.y, to.x, to.y]);
    boxes.forEach((a, index) => boxes.slice(index + 1).forEach((b) => assert.ok(a[2] + 1.9 < b[0] || b[2] + 1.9 < a[0] || a[3] + 1.9 < b[1] || b[3] + 1.9 < a[1], "two rooms meet")));
    assert.deepEqual([Math.max(...boxes.map((one) => one[2])), Math.max(...boxes.map((one) => one[3]))], box.slice(2));
    for (const { steps: [walls, windows, doors] } of changes) {
      const ownerOf = ({ ownerWallId }) => walls.params.wallsData[Number(/\d+/.exec(ownerWallId.resultOf.path)[0])].favoriteName;
      assert.ok(windows.params.windowsData.every((one) => ownerOf(one) === "Outside") && doors.params.doorsData.every((one) => ownerOf(one) === "Inside"));
      const roomOf = ({ ownerWallId }) => Math.floor(Number(/\d+/.exec(ownerWallId.resultOf.path)[0]) / 4);
      const first = changes[0].steps[0] === walls ? 0 : 50;
      assert.deepEqual(rooms.slice(first, first + doors.params.doorsData.length).map(({ windows: many }) => many), doors.params.doorsData.map((_, room) => windows.params.windowsData.filter((one) => roomOf(one) === room).length), "each room has its own windows");
      assert.equal(new Set(doors.params.doorsData.map(({ ownerWallId }) => ownerWallId.resultOf.path)).size, doors.params.doorsData.length, "each room has its own door");
    }
  }
});

test("another zone over a room, a terrace before it or a door beside its windows does not cost the recipe an opening", programme, async () => {
  const source = `import { officeRecipes } from "${MOUNT}programme-rooms/scripts/office-recipes.js";
import { sampleElements, sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
const zone = (number, name, [x1, y1, x2, y2]) => ({ guid: "E0000000-0000-4000-8000-00000000009" + number, type: "Zone", details: { name, height: 3, polygonOutline: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([x, y]) => ({ x, y })), holes: [] }, quantities: { netArea: (x2 - x1) * (y2 - y1) } });
const recipe = async (elements) => {
  const { width, depth, walls, openings } = (await officeRecipes(sampleModel(elements))).recipes.Classroom;
  return { size: [width, depth], outer: walls.window.thickness, sides: walls.sides?.thickness ?? null, openings: openings.map(({ type, wall, count }) => [type, wall, count]) };
};
export default async function () {
  const groupRoom = { ...sampleElements()[4], guid: "B0000000-0000-4000-8000-000000000099", details: { ...sampleElements()[4].details, begCoordinate: { x: 8, y: 0.4 }, endCoordinate: { x: 8, y: 5.9 }, begThickness: 0.15, endThickness: 0.15 } };
  const parted = [...sampleElements().map((one) => (one.details.name === "Classroom" ? { ...zone(3, "Classroom", [0.4, 0.4, 7.9, 5.9]), guid: one.guid } : one)), groupRoom, zone(4, "Group room", [8.1, 0.4, 11.6, 5.9])];
  const doorOutside = sampleElements().map((one) => (one.type === "Door" ? { ...one, details: { ...one.details, centerOffset: 10.5, ownerElementId: { guid: sampleElements()[0].guid } } } : one));
  const numbered = sampleElements().map((one) => (one.type === "Zone" ? { ...one, details: { ...one.details, name: one.details.name === "Corridor" ? "Office 2.01" : "Office 1.01" } } : one));
  return {
    plain: await recipe(sampleElements()), whole: await recipe([...sampleElements(), zone(1, "Gross floor", [0, 0, 12, 8])]),
    terrace: await recipe([...sampleElements(), zone(2, "Terrace", [0, -4, 12, 0])]), doorOutside: await recipe(doorOutside), parted: await recipe(parted), partedTerrace: await recipe([...parted, zone(2, "Terrace", [0, -4, 12, 0])]), kinds: Object.keys((await officeRecipes(sampleModel(numbered))).recipes),
  };
}`;
  const body = await run("recipes beside other zones", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  const { plain, whole, terrace, doorOutside, parted, partedTerrace, kinds } = body.value;
  assert.deepEqual(plain, { size: [11.2, 5.5], outer: 0.4, sides: null, openings: [["window", "window", 3], ["door", "corridor", 1]] });
  assert.deepEqual([whole, terrace], [plain, plain]);
  assert.equal(parted.sides, 0.15);
  assert.deepEqual(partedTerrace, parted, "the window wall is no side wall, whatever lies before it");
  assert.deepEqual(doorOutside.openings, [["window", "window", 3], ["door", "window", 1]]);
  assert.deepEqual(kinds, ["Office"]);
});

test("a room that loses its window says so, a window without a number is one, and a door leaves the windows their place", programme, async () => {
  const source = `import { programmeRooms } from "${MOUNT}programme-rooms/scripts/programme-rooms.js";
const as = (favorite) => ({ favorite, drawnAs: { favoriteName: favorite } });
const base = { width: 9, depth: 7, height: 3, walls: { sides: as("Wall") }, zone: as("Zone") };
const window = (width, more = {}) => ({ type: "window", wall: "window", width, height: 1.8, sill: 0.9, ...as("Window"), ...more });
const drawn = (name, area, recipe) => programmeRooms({ rooms: [{ no: "1", name, count: 1, area }], recipes: { Office: { ...base, ...recipe } }, story: 0 });
export default async function () {
  const shop = drawn("Office", 63, { openings: [window(2.2, { count: 3 }), { type: "door", wall: "window", width: 1, height: 2.1, ...as("Door") }] });
  const [, windows, doors] = shop.changes[0].steps;
  return {
    narrow: drawn("Office 1.02", 4.6, { width: 5, depth: 4, openings: [window(2.5, { count: 1 })] }).rooms, one: drawn("Office", 63, { openings: [window(2.2)] }).rooms,
    left: shop.left, spans: [...windows.params.windowsData, ...doors.params.doorsData].map(({ centerOffset, width }) => [centerOffset - width / 2, centerOffset + width / 2]).sort((a, b) => a[0] - b[0]),
  };
}`;
  const body = await run("programme windows", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  const { narrow, one, left, spans } = body.value;
  assert.deepEqual([narrow[0].recipe, narrow[0].windows, narrow[0].usualWindows], ["Office", 0, 1]);
  assert.deepEqual([one[0].windows, "usualWindows" in one[0]], [1, false]);
  assert.deepEqual([left, spans.length], [[], 4], "three windows and the door");
  assert.ok(spans.every(([from], index) => from >= (index ? spans[index - 1][1] : 0) + 0.1 - 1e-6));
});

test("a long answer that comes in pages is read to its end", programme, async () => {
  const source = `import { roomElements } from "${MOUNT}programme-rooms/scripts/open-model.js";
import { sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
const whole = sampleModel();
const inPages = async ({ pageToken, ...input }) => {
  const page = await whole(input);
  const list = page.answer.detailsOfElements;
  return list ? { answer: { detailsOfElements: pageToken ? list.slice(5) : list.slice(0, 5) }, nextPageToken: pageToken ? null : "next" } : page;
};
export default async () => [(await roomElements(whole)).elements.length, (await roomElements(inPages)).elements.length];`;
  const body = await run("answers in pages", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, [12, 12]);
});

test("the free place lies east of everything, also of what stands in plan only", programme, async () => {
  const source = `import { besideModel } from "${MOUNT}programme-rooms/scripts/open-model.js";
const model = (boxes) => async ({ name, arguments: { elements } }) => ({ nextPageToken: null, answer: {
  elements_get_element_table: () => ({ rows: boxes.map((_, index) => [String(index), "Mesh"]), totalRowCount: boxes.length }),
  elements_get3_d_bounding_boxes: () => ({ boundingBoxes3D: elements.map(({ elementId }) => (boxes[elementId.guid].solid ? { boundingBox3D: boxes[elementId.guid].solid } : { error: {} })) }),
  elements_get2_d_bounding_boxes: () => ({ boundingBoxes2D: elements.map(({ elementId }) => ({ boundingBox2D: boxes[elementId.guid].flat })) }),
}[name]() });
export default async () => [await besideModel(model([])), await besideModel(model([{ solid: { xMax: 30, yMin: -5 } }, { flat: { xMax: 42, yMin: 1 } }]))];`;
  const body = await run("free place", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, [[0, 0], [52, -5]]);
});

test("the example of the skill proposes every card, names them and waits for a room that is left", programme, async () => {
  const blocks = [...folders.get("programme-rooms").get("SKILL.md").toString("utf8").matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => code);
  const [setUp, example] = [blocks[0], blocks.at(-1)].map((code) => code.replace('import tools from "agent-tools"', ""));
  const sourceFor = (area, agreed) => `import { sampleModel } from "${MOUNT}model-lists/scripts/sample-model.js";
import { officeRecipes } from "${MOUNT}programme-rooms/scripts/office-recipes.js";
const model = sampleModel();
const answers = { favorites_get_favorites_by_type: () => ({ favorites: [] }), elements_get_element_table: ({ filter }) => (filter.types ? null : { rows: [["one", "Morph"]], totalRowCount: 1 }), elements_get3_d_bounding_boxes: ({ elements }) => ({ boundingBoxes3D: elements.map(() => ({ boundingBox3D: { xMax: 12, yMin: 0 } })) }) };
const asked = [];
const tools = { call_operation: async ({ name, input }) => {
  if (name === "cad-read") return { text: "", data: { result: { answer: answers[input.name]?.(input.arguments) ?? (await model(input)).answer } } };
  asked.push({ title: input.title, replaces: input.replaces });
  return { text: 'Change 00000000-0000-4000-8000-00000000000' + asked.length + ', "Rooms", in Project: previewed.', data: null };
} };
const confirmed = (await officeRecipes(model)).recipes;
const rooms = [{ no: "1", group: "A", name: "Classroom", count: 60, area: 63 }, { no: "2", group: "A", name: "Store", count: 1, area: ${area} }];
${setUp}
${example.replace("export default async", "const example = async").replace("const agreed = []", `const agreed = ${agreed}`).replace("const replaces = []", 'const replaces = ["earlier"]')}
export default async () => { const { cards, proposed, left } = await example(); return { cards, proposed, left, asked }; };`;
  const [open, whole] = [await run("example with a room left", sourceFor("null", "[]"), mountOf("programme-rooms")), await run("example", sourceFor("null", '["2"]'), mountOf("programme-rooms"))];
  for (const body of [open, whole]) assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual([open.value.proposed, open.value.asked, open.value.left[0].why], [false, [], "noArea"]);
  assert.deepEqual(whole.value.cards.map((id) => id.at(-1)), ["1", "2"]);
  assert.deepEqual(whole.value.asked.map(({ replaces }) => replaces), [["earlier"], []]);
});

test("two walls of one build-up on two layers each keep their layer", programme, async () => {
  const source = `import { programmeRooms } from "${MOUNT}programme-rooms/scripts/programme-rooms.js";
const wall = (layer, layerIndex) => ({ composite: "Brick", layer, drawnAs: { layerIndex } });
const recipe = { width: 5, depth: 4, height: 3, walls: { window: wall("Shell", 1), corridor: wall("Fit-out", 2), sides: wall("Fit-out", 2) }, openings: [], zone: { drawnAs: {} } };
export default async function () {
  return programmeRooms({ rooms: [{ no: "1", name: "Office", count: 1, area: 20 }], recipes: { Office: recipe }, story: 0 }).changes[0].steps[0].params.wallsData.map(({ layerIndex }) => layerIndex).sort();
}`;
  const body = await run("programme layers", source, mountOf("programme-rooms"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, [1, 2, 2, 2]);
});

const noPlans = folders.has("plan-revision") ? false : "SKILLS_DIR holds no plan-revision skill";
const PLANS = `import { readFile, writeFile } from "node:fs/promises";
import { planRevision } from "${MOUNT}plan-revision/scripts/plan-revision.js";
import { sampleDxf } from "${MOUNT}plan-revision/scripts/sample-plans.js";
const compared = async (before, after, more = {}) => {
  await writeFile("/workspace/before.dxf", before);
  await writeFile("/workspace/after.dxf", after);
  return planRevision({ before: { file: "/workspace/before.dxf" }, after: { file: "/workspace/after.dxf" }, ...more });
};
const listed = ({ changes }) => changes.map(({ title, detail }) => [title, detail]);
const refusal = (asked) => asked().then(() => null, (error) => error.message);
`;

test("two states of a floor plan give every change once, whatever unit, origin and wall pieces each file was saved with", { skip: noPlans }, async () => {
  const source = `${PLANS}export default async function () {
  const same = await compared(sampleDxf("before", { splitWalls: true }), sampleDxf("before", { unit: 0.001 }));
  const plain = await compared(sampleDxf("before"), sampleDxf("after"));
  const other = await compared(sampleDxf("before", { shift: [123.4, -56.7], unit: 0.01, splitWalls: true }), sampleDxf("after"));
  const rebuilt = await compared(sampleDxf("before"), sampleDxf("before").replace(/Wand - Tragend(?=\\n2\\nSOLID(?![\\s\\S]*HATCH))/, "Beton-Wand"));
  return { rebuilt: [listed(rebuilt), rebuilt.notes.wallsOnAnotherLayer], same: listed(same), plain: listed(plain), other: listed(other), shift: other.laid.shift.map((one) => Math.round(one * 100) / 100) };
}`;
  const body = await run("plan revision", source, mountOf("plan-revision"));
  assert.equal(body.status, "ok", body.stderr);
  const changes = [
    ["Fenster entfällt", "Öffnung wird Wand"], ["Raumstempel geändert", "13,05 m² statt 20,70 m²"], ["Wand neu", "3,60 m lang, mit einer Tür"],
    ["Raumstempel neu", "04 Abstellraum 7,20 m²"], ["Tür versetzt", "um 90 cm"], ["Aufbau geändert", "AW02 statt AW01"],
  ];
  assert.deepEqual(body.value, { rebuilt: [[], [{ layer: "Beton-Wand", area: 0.9 }]], same: [], plain: changes, other: changes, shift: [-123.4, 56.7] });
});

test("the drawing of the changes holds as much new and removed wall as the plans do, and what a person settled", { skip: noPlans }, async () => {
  const source = `${PLANS}import { readDxf } from "${MOUNT}plan-revision/scripts/read-dxf.js";
import { netArea } from "${MOUNT}plan-revision/scripts/geometry.js";
export default async function () {
  const [before, after] = [sampleDxf("before", { unit: 0.001 }), sampleDxf("after", { unit: 0.001 })];
  const { changes } = await compared(before, after);
  const settled = { [changes[5].key]: "unchanged", [changes[4].key]: "open" };
  const drawn = await compared(before, after, { settled, write: "/workspace/Changes", title: "Ground floor" });
  const plan = readDxf(await readFile("/workspace/Changes.dxf"));
  const areas = (layer) => plan.fills.filter((fill) => fill.layer === layer).map(({ loops }) => netArea(loops));
  const built = areas("PW_NEU").reduce((sum, area) => sum + area, 0);
  return { unit: plan.unit, new: Math.round(1000 * built) / 1000, gone: areas("PW_ENTFAELLT").some((area) => Math.abs(area - 0.18) < 0.001), stamps: plan.texts.filter(({ layer }) => layer === "PW_ENTFAELLT").map(({ text }) => text), unsure: drawn.unsure, count: drawn.changes.length, grey: plan.texts.some(({ text, layer }) => text === "AW02" && layer === "PW_UNVERAENDERT") };
}`;
  const body = await run("plan revision drawn", source, mountOf("plan-revision"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, { unit: 0.001, new: 0.99, gone: true, stamps: ["20,70 m²"], unsure: [5], count: 5, grey: true });
  assert.ok(body.files.some(({ path }) => path === "/workspace/Changes.pdf"));
});

test("a story of the open model whose answer comes in pages keeps all its walls", { skip: noPlans }, async () => {
  const source = `import { readOpenModel } from "${MOUNT}plan-revision/scripts/read-model.js";
import { sampleModel } from "${MOUNT}model-stamps/scripts/sample-model.js";
const wallAt = (index) => {
  const corners = [[0, 0], [6, 0], [6, 0.3], [0, 0.3]].map(([x, y]) => [x, y + index * 2]);
  const vertices = [0, 2.8].flatMap((z) => corners.map(([x, y]) => ({ x, y, z })));
  const polygons = [[3, 2, 1, 0], [4, 5, 6, 7], ...[0, 1, 2, 3].map((from) => [from, (from + 1) % 4, 4 + ((from + 1) % 4), 4 + from])].map((vertexIds) => ({ vertexIds }));
  return { guid: "wall" + index, type: "Wall", id: "", bodies: [{ vertices, polygons }], details: { height: 2.8, bottomOffset: 0 } };
};
const inPages = (read, size) => async (input) => {
  const { answer } = await read(input);
  const [list] = Object.keys(answer).filter((key) => /OfElements|geometries/.test(key));
  if (!list) return { answer, nextPageToken: null };
  const from = Number(input.pageToken ?? 0);
  return { answer: { [list]: answer[list].slice(from, from + size) }, nextPageToken: from + size < answer[list].length ? String(from + size) : null };
};
export default async function () {
  const model = sampleModel(Array.from({ length: 7 }, (_, index) => wallAt(index)));
  const cutOff = async (input) => ({ ...(await inPages(model, 3)(input)), nextPageToken: null });
  return { fills: (await readOpenModel(inPages(model, 3), { story: 0 })).fills.length, refused: await readOpenModel(cutOff, { story: 0 }).catch(({ message }) => message) };
}`;
  const body = await run("a large story", source, mountOf("plan-revision"));
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value.fills, 7);
  assert.match(body.value.refused, /answered for 3 of 7 elements/);
});

test("a plan that cannot be compared is refused with what to do, not drawn", { skip: noPlans }, async () => {
  const source = `${PLANS}export default async function () {
  const plan = sampleDxf("before");
  const wider = plan.replace(/\\n(\\d+\\.\\d{6})(?=\\n)/g, (_, value) => "\\n" + (value * 1.37).toFixed(6));
  return { dwg: await refusal(() => compared("AC1032\\0\\0", plan)), empty: await refusal(() => compared("0\\nSECTION\\n2\\nENTITIES\\n0\\nENDSEC\\n0\\nEOF\\n", plan)), other: await refusal(() => compared(plan, wider)), key: await refusal(() => compared(plan, plan, { settled: { "1/1": "unchanged" } })) };
}`;
  const body = await run("plan revision refused", source, mountOf("plan-revision"));
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value.dwg, /DWG file.*Save as > DXF/);
  assert.match(body.value.empty, /no drawing/);
  assert.match(body.value.other, /do not lie on each other/);
  assert.match(body.value.key, /no change 1\/1/);
});

const noHistory = folders.has("project-history") ? false : "SKILLS_DIR holds no project-history";
const HISTORY = `import { agree, daysIn, readDate, readValue } from "${MOUNT}project-history/scripts/values.js";
import { collect, missingNumbers } from "${MOUNT}project-history/scripts/record.js";
import { chronicle, courseOf } from "${MOUNT}project-history/scripts/chronicle.js";
import { sampleEntries, sampleProject } from "${MOUNT}project-history/scripts/sample-project.js";
`;

test("a project's history is read from dates and values as offices write them, and what cannot be compared says so", { skip: noHistory }, async () => {
  const source = `${HISTORY}
const PAIRS = [
  ["18 cm", "0,18 m", true], ["18 cm", "180 mm", true], ["18cm", "18,0 cm", true], ["16 cm", "18 cm", false],
  ["mind. 18 cm", "20 cm", true], ["mind. 18 cm", "16 cm", false], ["≥ 18 cm", "≥ 20 cm", true], ["max. 25 cm", "mind. 30 cm", false],
  ["16 bis 18 cm", "17 cm", true], ["16-18 cm", "20 cm", false], ["1.200 m²", "1200 m2", true], ["1.234,5 m²", "1234,50 qm", true], ["1.200 m²", "1,2 m²", false],
  ["REI 90", "REI90", true], ["REI 90", "REI 60", false], ["0,18 W/m²K", "0,18 W/(m²K)", true], ["0,18 W/m²K", "0,20 W/m²K", false],
  ["18 cm", "18", null], ["18 cm", "3 m²", null], ["18 cm", "18 cm EPS", null], ["", "18 cm", null],
];
export default () => ({
  wrong: PAIRS.filter(([one, other, expected]) => agree(readValue(one), readValue(other)) !== expected || agree(readValue(other), readValue(one)) !== expected),
  english: agree(readValue("1,200 m²", "."), readValue("1200 m²", ".")) && agree(readValue("0.18 m", "."), readValue("18 cm", ".")),
  dates: ["22.05.2026", "2026-05-22", "5. 3. 2026", "2026-10", "10.2026", "2026", "31.02.2026", "Oktober", ""].map((date) => { const read = readDate(date); return read && read.from + (read.exact ? "" : " to " + read.to); }),
  days: daysIn("2026-10-14_Protokoll vom 3.9.26, Plan 1.23.4567, DN 100"),
})`;
  const body = await run("history-values", source, mountOf("project-history"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value.wrong, []);
  assert.equal(body.value.english, true);
  assert.deepEqual(body.value.dates, ["2026-05-22", "2026-05-22", "2026-03-05", "2026-10-01 to 2026-10-31", "2026-10-01 to 2026-10-31", "2026-01-01 to 2026-12-31", null, null, null]);
  assert.deepEqual(body.value.days, ["2026-10-14", "2026-09-03"]);
});

test("a chronicle marks who still holds to an older value, does not call a change or an open order a contradiction, and says what holds today", { skip: noHistory }, async () => {
  const source = `${HISTORY}
const row = ([date, value, more = {}], index) => ({ n: index + 1, date, when: readDate(date), value, ...more });
const CASES = {
  "a change is no contradiction": [["2026-03-01", "16 cm"], ["2026-05-01", "18 cm"], ["2026-07-01", "20 cm"]],
  "a later source falls back": [["2026-03-01", "16 cm"], ["2026-05-01", "18 cm"], ["2026-07-01", "16 cm"]],
  "a decision goes back": [["2026-03-01", "16 cm"], ["2026-05-01", "18 cm"], ["2026-07-01", "16 cm", { settled: true }]],
  "a requirement is missed": [["2026-05-01", "mind. 18 cm", { who: "A" }], ["2026-07-01", "14 cm", { who: "B" }]],
  "who asked lowers it": [["2026-05-01", "mind. 18 cm", { who: "A" }], ["2026-07-01", "16 cm", { who: "A" }]],
  "a decision misses a requirement": [["2026-05-01", "mind. 18 cm", { who: "A" }], ["2026-07-01", "14 cm", { who: "B", settled: true }]],
  "two on one day": [["2026-05-01", "18 cm"], ["2026-05-01", "20 cm"]],
  "a year against a day": [["2026", "16 cm"], ["2026-05-01", "18 cm"]],
  "said again": [["2026-03-01", "18 cm"], ["2026-05-01", "0,18 m"], ["2026-07-01", "180 mm"]],
  "a unit is missing": [["2026-03-01", "18 cm"], ["2026-05-01", "16"]],
  "only the drawing is behind": [["2026-03-01", "18 cm", { shows: "Detail" }], ["2026-07-01", "20 cm"]],
};
export default () => Object.fromEntries(Object.entries(CASES).map(([name, rows]) => {
  const { conflicts, unclear, today, changes } = courseOf(rows.map(row), ",");
  return [name, [conflicts.map(({ entry, against }) => entry + ">" + against).join(), unclear.length, changes.length, today.value, today.since, today.settled, today.behind.map(({ where }) => where).join()]];
}))`;
  const body = await run("history-course", source, mountOf("project-history"));
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, {
    "a change is no contradiction": ["", 0, 2, "20 cm", 3, false, ""],
    "a later source falls back": ["3>2", 0, 1, "18 cm", 2, false, ""],
    "a decision goes back": ["", 0, 2, "16 cm", 3, true, ""],
    "a requirement is missed": ["2>1", 0, 0, "mind. 18 cm", 1, false, ""],
    "who asked lowers it": ["", 0, 1, "16 cm", 2, false, ""],
    "a decision misses a requirement": ["2>1", 0, 1, "14 cm", 2, true, ""],
    "two on one day": ["2>1", 0, 0, "18 cm", 1, false, ""],
    "a year against a day": ["", 1, 1, "18 cm", 2, false, ""],
    "said again": ["", 0, 0, "180 mm", 1, false, ""],
    "a unit is missing": ["", 1, 0, "18 cm", 1, false, ""],
    "only the drawing is behind": ["", 0, 1, "20 cm", 2, false, "Detail"],
  });
});

test("a chronicle refuses what no source says or dates, and names the gaps and failed reads", { skip: noHistory }, async () => {
  const source = `${HISTORY}
const change = (index, patch) => { const { entries, ...rest } = sampleEntries(); return { projectId: "p", ...rest, entries: entries.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)) }; };
const problems = async (index, patch) => (await chronicle(sampleProject(), change(index, patch))).problems.map(({ entry, problem }) => entry + ": " + problem);
const doc = (name, day) => ({ name, day, type: null });
export default async () => {
  const whole = await chronicle(sampleProject(), { projectId: "p", ...sampleEntries() });
  const limited = await collect(sampleProject({ broken: ["bim-model-list", "project-get decisions", "mail-get held"] }), { projectId: "p", asks: ["Attika"] });
  const nothing = await collect(sampleProject({ documents: [] }), { projectId: "p", asks: ["Attika"] });
  return {
    table: whole.table, today: whole.today[0], gaps: whole.gaps.map(({ kind }) => kind),
    invented: await problems(1, { quote: "mindestens 24 cm" }), otherDay: await problems(0, { date: "2026-02-01" }), undated: await problems(0, { date: "bald" }),
    unsourced: await problems(0, { source: {} }), unquoted: await problems(0, { quote: undefined }), noDecision: await problems(0, { source: { decision: 9 } }), strange: await problems(0, { source: { documentId: "other", page: 1 } }),
    revisions: limited.documents.flatMap(({ revisions = [] }) => revisions.map(({ index, day }) => [index, day])), looked: limited.gaps.filter(({ kind }) => kind === "could not be looked up").map(({ what }) => what), found: limited.documents.length,
    nothing: [nothing.documents.length, nothing.record.documents, nothing.gaps.length],
    numbers: missingNumbers([doc("Protokoll 3 2026-03-01.pdf", "2026-03-01"), doc("Protokoll 4 2026-04-01.pdf", "2026-04-01"), doc("Protokoll 6 2026-06-01.pdf", "2026-06-01"), doc("Plan 1.pdf", "2026-01-01"), doc("Plan 9.pdf", "2026-01-01")]).map(({ number }) => number),
    fewNumbers: missingNumbers([doc("Protokoll 3.pdf", "2026-03-01"), doc("Protokoll 40.pdf", "2026-04-01")]).length,
  };
}`;
  const body = await run("history-record", source, mountOf("project-history"));
  assert.equal(body.status, "ok", body.stderr);
  const { table, today, ...rest } = body.value;
  assert.match(table, /\| 09\.09\.2026 \| [^|]+ \| Statik \| [^|]+ \[S4\] \| \*\*Widerspruch zu 22\.05\.2026\*\* \|/);
  assert.match(table, /\| 14\.10\.2026 \| Protokoll vom 14\.10\.2026 liegt nicht im Projekt \|[ |]+\*\*Lücke\*\* \|/);
  assert.equal(table.split("\n").length, 2 + 5 + 2);
  assert.deepEqual([today.value, today.since, today.settled, today.lastSettled.value, today.behind], ["20 cm", "17.12.2026", false, "18 cm", [{ where: "Einreichplan", value: "16 cm", entry: 1 }]]);
  assert.deepEqual(rest, {
    gaps: ["mentioned and not there", "missing record", "not read", "no reason on record"],
    invented: ["2: the quote does not stand in the document"], otherDay: ["1: nothing dates this to 2026-02-01"], undated: ["1: no date"],
    unsourced: ["1: no source"], unquoted: ["1: no quote"], noDecision: ["1: there is no decision 9"], strange: ["1: the document is not there"],
    revisions: [["A", "2026-08-03"], ["B", "2026-12-17"]], looked: ["held mail", "decisions", "models"], found: 5, nothing: [0, 0, 0], numbers: [5], fewNumbers: 0,
  });
});

test("a waiting mail goes by its party, date and matter when that is certain, and everything else is asked or left with its reason", { skip: folders.has("mail-filing") ? false : "SKILLS_DIR holds no mail-filing" }, async () => {
  const source = `import { filingPlan, topicOf, waitingMails } from "${MOUNT}mail-filing/scripts/filing.js";
import { sampleFolders, sampleMail, sampleMailbox } from "${MOUNT}mail-filing/scripts/sample-mailbox.js";
const plan = async (mails, options, folders) => filingPlan(await waitingMails(sampleMailbox(mails, folders), "p"), options);
const thread = { threadId: "t1", name: "Attika", folderPath: "Correspondence/Statik", preselected: true, full: false };
const twice = { filename: "Same.pdf", preselected: false, duplicateOf: { name: "Same.pdf" } };
const into = ({ change }) => change?.mails.map(({ parts, message }) => [parts.map(({ newFolderPath, name }) => newFolderPath + "/" + name), message.thread.action, message.thread.newFolderPath ?? message.thread.mailThreadId]) ?? null;
const statik = (id, subject, more) => sampleMail(id, "statik.example", subject, more);
export default async () => {
  const first = await plan();
  return {
    first: into(first), asked: first.ask.map(({ mailId, options }) => [mailId, options.map((path) => path.split("/").at(-1))]), left: first.left.map(({ mailId, reason }) => [mailId, reason]),
    answered: into(await plan(undefined, { choices: { 2: "Correspondence/Bauphysik", 3: "Correspondence" }, topics: { 3: "Angebot: Fassade" } })).map(([, , folder]) => folder),
    reply: into(await plan([statik("1", "Re: Attika", { threadCandidates: [thread] })])), alone: into(await plan([statik("1", "Re: Attika", { threadCandidates: [thread] })], { eachAlone: true })),
    sameDay: (await plan([statik("1", "Attika"), statik("2", "Decke"), statik("3", "AW: Attika")])).left.map(({ mailId }) => mailId),
    numbered: into(await plan([statik("1", "Attika")], {}, [...sampleFolders, { id: "x", access: "write", path: "Correspondence/Statik/2026-12-17 – Attika" }]))[0][2],
    night: into(await plan([statik("1", "Attika", { sentAt: "2026-12-16T23:30:00.000Z" })]))[0][2],
    memory: into(await plan([sampleMail("1", "unknown.example", "Offer", { senderFolders: [{ path: "Correspondence/2026-01-02 – Offer", count: 1 }, { path: "Correspondence", count: 2 }] })]))[0][2],
    readOnly: (await plan([statik("1", "Attika")], {}, sampleFolders.map((folder) => ({ ...folder, access: "read" })))).ask.length,
    noSubject: (await plan([statik("1", "AW: ")])).ask.map(({ missing }) => missing),
    twice: (await plan([statik("1", "Attika", { files: ["New.pdf", twice] })])).filed.map(({ files, notFiled }) => [files, notFiled]),
    masked: (await plan([(() => { const mail = statik("1", "Attika"); mail.parts[0].contentFindings = [{}]; return mail; })()])).change, empty: await plan([]),
    topics: ["RE: AW: [EXTERN] Plan 3/4", "Re Statik", "WG: Fwd: a:b?"].map(topicOf),
  };
}`;
  const body = await run("mail-filing", source, mountOf("mail-filing"));
  assert.equal(body.status, "ok", body.stderr);
  const attika = "Correspondence/Statik/2026-12-17 – Attika";
  assert.deepEqual(body.value, {
    first: [[[`${attika} Bewehrung Achse 3/Calculation.pdf`], "create", `${attika} Bewehrung Achse 3`]],
    asked: [["2", ["Bauphysik", "Brandschutz"]], ["3", []]], left: [["4", "the sender is not confirmed"]],
    answered: [`${attika} Bewehrung Achse 3`, "Correspondence/Bauphysik/2026-12-17 – Attika Dämmung", "Correspondence/2026-12-17 – Angebot Fassade"],
    reply: [[[`${attika}/Calculation.pdf`], "append", "t1"]], alone: [[[`${attika}/Calculation.pdf`], "create", attika]],
    sameDay: ["3"], numbered: `${attika} (2)`, night: attika, memory: "Correspondence/2026-12-17 – Offer", readOnly: 1, noSubject: ["a subject"],
    twice: [[["New.pdf"], [{ filename: "Same.pdf", already: "Same.pdf" }]]], masked: null,
    empty: { change: null, filed: [], ask: [], left: [], waitingAfterThisRound: 0 },
    topics: ["Plan 3 4", "Re Statik", "a b"],
  });
});

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { extractText, getDocumentProxy } from "unpdf";
import manifest from "../libraries.json" with { type: "json" };
import { b64, returned, startRunner } from "./harness.mjs";

let runner;
before(async () => {
  runner = await startRunner({ slots: 2 });
});
after(async () => {
  await runner?.stop();
});

async function ok(body) {
  const started = Date.now();
  const { http, body: result } = await runner.run(body);
  assert.equal(http, 200);
  assert.equal(result.status, "ok", result.stderr);
  return { ...result, wallMs: Date.now() - started };
}

const timings = {};

const CASES = {
  async "cloudflare-puppeteer"() {
    const result = await ok({
      source: `import puppeteer, { connect, launch } from "@cloudflare/puppeteer";
        export default async () => ({
          shape: [typeof puppeteer.launch, typeof connect, typeof launch, typeof env.BROWSER.fetch],
          launched: await puppeteer.launch(env.BROWSER).then(() => "launched", (error) => error.message),
        });`,
    });
    assert.deepEqual(result.value.shape, ["function", "function", "function", "function"]);
    assert.match(result.value.launched, /no browser/, "this suite's runner has none; test/browser.test.mjs drives a real one");
    return result;
  },
  async docx() {
    const result = await ok({
      source: `import { Document, Packer, Paragraph, Table, TableRow, TableCell } from "docx";
        import { writeFile } from "node:fs/promises";
        export default async (rows) => {
          const table = new Table({ rows: rows.map((r) => new TableRow({ children: r.map((c) => new TableCell({ children: [new Paragraph(String(c))] })) })) });
          const doc = new Document({ sections: [{ children: [new Paragraph("Flächenaufstellung"), table] }] });
          await writeFile("/workspace/flaechen.docx", new Uint8Array(await Packer.toArrayBuffer(doc)));
        }`,
      input: [["EG", "Wohnen", 32.4], ["OG", "Zimmer 1", 14.8]],
    });
    const xml = await (await JSZip.loadAsync(returned(result, "/workspace/flaechen.docx"))).file("word/document.xml").async("string");
    assert.match(xml, /Flächenaufstellung/);
    assert.match(xml, /Zimmer 1/);
    return result;
  },

  async exceljs() {
    const result = await ok({
      source: `import ExcelJS from "exceljs";
        import { writeFile } from "node:fs/promises";
        export default async (rows) => {
          const wb = new ExcelJS.Workbook();
          const ws = wb.addWorksheet("Flächen");
          ws.addRow(["Geschoss", "Raum", "Fläche m²"]);
          rows.forEach((r) => ws.addRow(r));
          ws.addRow(["", "Summe", { formula: "SUM(C2:C" + (rows.length + 1) + ")" }]);
          await writeFile("/workspace/flaechen.xlsx", new Uint8Array(await wb.xlsx.writeBuffer()));
        }`,
      input: [["EG", "Wohnen", 32.4], ["EG", "Küche", 11.2], ["OG", "Zimmer 1", 14.8]],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(returned(result, "/workspace/flaechen.xlsx"));
    const sheet = wb.getWorksheet("Flächen");
    assert.equal(sheet.getCell("C5").formula, "SUM(C2:C4)");
    assert.equal(sheet.getCell("B3").value, "Küche");
    return result;
  },

  async "pdf-lib"() {
    const result = await ok({
      source: `import { PDFDocument, StandardFonts } from "pdf-lib";
        import { readFile, writeFile } from "node:fs/promises";
        export default async () => {
          const made = await PDFDocument.create();
          const font = await made.embedFont(StandardFonts.Helvetica);
          made.addPage().drawText("Planliste Index B", { x: 50, y: 700, font, size: 18 });
          await writeFile("/workspace/made.pdf", await made.save());
          const loaded = await PDFDocument.load(await readFile("/workspace/made.pdf"));
          loaded.addPage();
          await writeFile("/workspace/made.pdf", await loaded.save());
          return loaded.getPageCount();
        }`,
    });
    assert.equal(result.value, 2);
    assert.equal(returned(result, "/workspace/made.pdf").subarray(0, 5).toString(), "%PDF-");
    return result;
  },

  async unpdf() {
    const result = await ok({
      source: `import { PDFDocument, StandardFonts } from "pdf-lib";
        import { extractText, getDocumentProxy } from "unpdf";
        export default async () => {
          const doc = await PDFDocument.create();
          const font = await doc.embedFont(StandardFonts.Helvetica);
          doc.addPage().drawText("Bebauungsplan Nummer 42", { x: 50, y: 700, font, size: 14 });
          const pdf = await getDocumentProxy(await doc.save());
          const { totalPages, text } = await extractText(pdf, { mergePages: true });
          return { totalPages, text };
        }`,
    });
    assert.equal(result.value.totalPages, 1);
    assert.match(result.value.text, /Bebauungsplan Nummer 42/);
    return result;
  },

  async mathjs() {
    const result = await ok({
      source: `import { evaluate, det, unit } from "mathjs";
        export default () => ({
          area: evaluate("12.5 m * 4 m").toNumber("m^2"),
          det: det([[2, 1], [1, 3]]),
          cm: unit("1.2 m").toNumber("cm"),
        });`,
    });
    assert.deepEqual(result.value, { area: 50, det: 5, cm: 120 });
    return result;
  },

  async papaparse() {
    const result = await ok({
      source: `import Papa from "papaparse";
        export default (csv) => {
          const { data } = Papa.parse(csv, { header: true, delimiter: ";", skipEmptyLines: true });
          return { rows: data, back: Papa.unparse(data, { delimiter: ";" }) };
        }`,
      input: "Raum;Fläche\nWohnen;32,4\nKüche;11,2\n",
    });
    assert.deepEqual(result.value.rows, [{ Raum: "Wohnen", Fläche: "32,4" }, { Raum: "Küche", Fläche: "11,2" }]);
    assert.match(result.value.back, /^Raum;Fläche\r?\nWohnen;32,4/);
    return result;
  },

  async "date-fns"() {
    const result = await ok({
      source: `import { addBusinessDays, format, parseISO } from "date-fns";
        export default () => format(addBusinessDays(parseISO("2026-11-13"), 1), "yyyy-MM-dd");`,
    });
    assert.equal(result.value, "2026-11-16");
    return result;
  },

  async jszip() {
    const result = await ok({
      source: `import JSZip from "jszip";
        import { writeFile } from "node:fs/promises";
        export default async () => {
          const zip = new JSZip();
          zip.file("liste.txt", "A-101 Index C");
          const bytes = await zip.generateAsync({ type: "uint8array" });
          await writeFile("/workspace/paket.zip", bytes);
          return (await JSZip.loadAsync(bytes)).file("liste.txt").async("string");
        }`,
    });
    assert.equal(result.value, "A-101 Index C");
    const zip = await JSZip.loadAsync(returned(result, "/workspace/paket.zip"));
    assert.equal(await zip.file("liste.txt").async("string"), "A-101 Index C");
    return result;
  },

  async vega() {
    const result = await ok({
      source: `import * as vega from "vega";
        import * as vegaLite from "vega-lite";
        import { expressionInterpreter } from "vega-interpreter";
        import { writeFile } from "node:fs/promises";
        export default async (rows) => {
          const spec = vegaLite.compile({ data: { values: rows }, mark: "bar",
            encoding: { x: { field: "room", type: "nominal" }, y: { field: "area", type: "quantitative" } } }).spec;
          const view = new vega.View(vega.parse(spec, null, { ast: true }), { expr: expressionInterpreter, renderer: "none" });
          const svg = await view.toSVG();
          await writeFile("/workspace/chart.svg", svg);
          return svg.length;
        }`,
      input: [{ room: "Wohnen", area: 32.4 }, { room: "Küche", area: 11.2 }],
    });
    const svg = returned(result, "/workspace/chart.svg").toString();
    assert.match(svg, /^<svg/);
    assert.match(svg, /Wohnen/);
    return result;
  },

  "vega-lite": () => CASES.vega(),
  "vega-interpreter": () => CASES.vega(),

  async pptxgenjs() {
    const result = await ok({
      source: `import PptxGenJS from "pptxgenjs";
        import { writeFile } from "node:fs/promises";
        export default async () => {
          const pptx = new PptxGenJS();
          pptx.addSlide().addText("Bauherrenbesprechung", { x: 1, y: 1, fontSize: 24 });
          await writeFile("/workspace/deck.pptx", await pptx.write({ outputType: "uint8array" }));
        }`,
    });
    const zip = await JSZip.loadAsync(returned(result, "/workspace/deck.pptx"));
    assert.match(await zip.file("ppt/slides/slide1.xml").async("string"), /Bauherrenbesprechung/);
    return result;
  },

  async marked() {
    const result = await ok({
      source: `import { marked } from "marked";
        export default () => marked.parse("# Protokoll\\n\\n- Punkt **eins**");`,
    });
    assert.match(result.value, /<h1>Protokoll<\/h1>/);
    assert.match(result.value, /<strong>eins<\/strong>/);
    return result;
  },

  async forme() {
    const result = await ok({
      source: `import { Document, Page, View, Text, Table, Row, Cell, Fixed, Svg, PageBreak, h, renderDocument } from "forme";
        import * as vega from "vega";
        import * as vegaLite from "vega-lite";
        import { expressionInterpreter } from "vega-interpreter";
        import { writeFile } from "node:fs/promises";
        export default async (rows) => {
          const spec = vegaLite.compile({ width: 300, height: 120, data: { values: rows.map(([, room, area]) => ({ room, area })) }, mark: "bar",
            encoding: { x: { field: "room", type: "nominal" }, y: { field: "area", type: "quantitative" } } }).spec;
          const view = new vega.View(vega.parse(spec, null, { ast: true }), { expr: expressionInterpreter, renderer: "none" });
          const svg = await view.toSVG();
          const size = /width="([\\d.]+)" height="([\\d.]+)"/.exec(svg);
          const cell = (text, style) => h(Cell, { style: { padding: 4, ...style } }, h(Text, null, text));
          const doc = h(Document, null,
            h(Page, { size: "A4", margin: 48 },
              h(Fixed, { position: "header" }, h(Text, { style: { fontSize: 8, color: "#555" } }, "Musterbüro – Baubeschreibung")),
              h(Fixed, { position: "footer" }, h(Text, { style: { fontSize: 8, textAlign: "right" } }, "Seite {{pageNumber}} von {{totalPages}}")),
              h(Text, { style: { fontSize: 18, fontWeight: "bold", marginBottom: 8 } }, "Flächenaufstellung"),
              h(Table, { columns: [{ width: { fraction: 0.2 } }, { width: { fraction: 0.55 } }, { width: { fraction: 0.25 } }] },
                h(Row, { header: true, style: { backgroundColor: "#e6e6e6" } }, cell("Geschoss"), cell("Raum"), cell("Fläche m²", { textAlign: "right" })),
                ...rows.map(([floor, room, area]) => h(Row, null, cell(floor), cell(room), cell(area.toLocaleString("de-AT", { minimumFractionDigits: 2 }), { textAlign: "right" })))),
              h(View, { style: { marginTop: 16 } }, h(Svg, { width: Number(size[1]), height: Number(size[2]), content: svg })),
              h(PageBreak, null),
              h(Text, null, "Anhang")));
          await writeFile("/workspace/flaechen.pdf", await renderDocument(doc));
        }`,
      input: [["EG", "Wohnen", 32.4], ["OG", "Zimmer 1", 14.8]],
    });
    const pdf = await getDocumentProxy(new Uint8Array(returned(result, "/workspace/flaechen.pdf")));
    const { text } = await extractText(pdf, { mergePages: true });
    assert.equal(pdf.numPages, 2);
    assert.match(text, /Zimmer 1/);
    assert.match(text, /32,40/);
    assert.match(text, /Seite 2 von 2/);
    return result;
  },

  async "agent-tools"() {
    const result = await ok({
      source: `import tools, { callTool } from "agent-tools";
        export default async () => ({
          shape: [typeof callTool, typeof tools.ifc_query],
          refused: await tools.ifc_query({}).then(() => "called", (error) => error.message),
        });`,
    });
    assert.deepEqual(result.value.shape, ["function", "function"]);
    assert.match(result.value.refused, /can call no tools/, "test/tools.test.mjs drives a run with tools");
    return result;
  },
  async "decimal.js"() {
    const result = await ok({
      source: `import Decimal from "decimal.js";
        export default () => new Decimal("0.1").plus("0.2").toString();`,
    });
    assert.equal(result.value, "0.3");
    return result;
  },
};

test("every manifest library has an isolate case, and no case lacks a manifest entry", () => {
  assert.deepEqual(Object.keys(CASES).sort(), manifest.libraries.map((lib) => lib.name).sort());
});

for (const lib of manifest.libraries) {
  test(`${lib.name} ${lib.version} works inside the isolate`, async () => {
    const result = await CASES[lib.name]();
    timings[lib.name] = `${result.wallMs} ms (run ${result.durationMs} ms)`;
  });
}

test("a skill's script the run imports reaches a library by its npm name, and does not come back", async () => {
  const { body } = await runner.run({
    source: `import { launch } from "/workspace/skills/docx/scripts/charts.js";
      export default async () => launch();`,
    files: [
      {
        path: "/workspace/skills/docx/scripts/charts.js",
        base64: b64(`import puppeteer from "@cloudflare/puppeteer";
          export const launch = () => puppeteer.launch(env.BROWSER).then(() => "launched", (error) => error.message);`),
      },
    ],
  });
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value, /no browser/, "this suite's runner has none: the import resolved and launch was reached");
  assert.deepEqual(body.files, [], "the script sent in is not returned as changed");
});

test("house-style is gone: a file takes its look from /workspace/design/", async () => {
  const { body } = await runner.run({ source: `import { colors } from "house-style"; export default () => colors;` });
  assert.equal(body.status, "error");
  assert.match(body.stderr, /house-style/);
});

test("TypeScript stripping adds only milliseconds", async () => {
  const body = { source: `export default (input) => input.map((x) => x * 2);`, input: [1, 2, 3] };
  const tsBody = { ...body, language: "ts", source: `type N = number;\nexport default (input: N[]): N[] => input.map((x: N) => x * 2);` };
  const js = [];
  const ts = [];
  for (let i = 0; i < 5; i++) {
    js.push((await ok(body)).durationMs);
    ts.push((await ok(tsBody)).durationMs);
  }
  const median = (values) => values.sort((a, b) => a - b)[2];
  timings.plainJsMedian = `${median(js)} ms`;
  timings.typescriptMedian = `${median(ts)} ms`;
  assert.ok(median(ts) - median(js) < 50, `ts ${median(ts)} ms vs js ${median(js)} ms`);
});

after(() => {
  console.log(`timings: ${JSON.stringify(timings)}`);
});

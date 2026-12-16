import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import JSZip from "jszip";
import { returned, startRunner } from "./harness.mjs";

let runner;
before(async () => {
  runner = await startRunner({ slots: 2 });
});
after(async () => {
  await runner?.stop();
});

async function run(source) {
  const { http, body } = await runner.run({ source });
  assert.equal(http, 200);
  assert.equal(body.status, "ok", body.stderr);
  return body;
}

async function entriesOf(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  return Object.values(zip.files).map((entry) => ({ name: entry.name, dir: entry.dir }));
}

const WRITERS = {
  pptx: `import PptxGenJS from "pptxgenjs";
    import { writeFile } from "node:fs/promises";
    export default async () => {
      const pptx = new PptxGenJS();
      pptx.addSlide().addText("Bauherrenbesprechung", { x: 1, y: 1, fontSize: 24 });
      await writeFile("/workspace/out.pptx", await pptx.write({ outputType: "uint8array" }));
    }`,
  docx: `import { Document, Packer, Paragraph } from "docx";
    import { writeFile } from "node:fs/promises";
    export default async () => {
      const doc = new Document({ sections: [{ children: [new Paragraph("Protokoll")] }] });
      await writeFile("/workspace/out.docx", await Packer.toBuffer(doc));
    }`,
  xlsx: `import ExcelJS from "exceljs";
    import { writeFile } from "node:fs/promises";
    export default async () => {
      const book = new ExcelJS.Workbook();
      book.addWorksheet("Flächen").addRow(["Wohnen", 32.4]);
      await writeFile("/workspace/out.xlsx", Buffer.from(await book.xlsx.writeBuffer()));
    }`,
  "a package a script opened with jszip and added a part to": `import JSZip from "jszip";
    import { writeFile } from "node:fs/promises";
    export default async () => {
      const zip = new JSZip();
      zip.file("ppt/fonts/font1.fntdata", "x");
      zip.file("[Content_Types].xml", "<Types/>");
      await writeFile("/workspace/out.pptx", await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
    }`,
};

describe("an Office file the run writes has no directory entries", () => {
  for (const [name, source] of Object.entries(WRITERS)) {
    test(name, async () => {
      const path = source.match(/\/workspace\/out\.\w+/)[0];
      const entries = await entriesOf(returned(await run(source), path));
      assert.ok(entries.length > 0);
      assert.deepEqual(entries.filter((entry) => entry.dir || entry.name.endsWith("/")), []);
    });
  }

  test("every part is still there and readable", async () => {
    const bytes = returned(await run(WRITERS.pptx), "/workspace/out.pptx");
    const zip = await JSZip.loadAsync(bytes);
    assert.match(await zip.file("ppt/slides/slide1.xml").async("string"), /Bauherrenbesprechung/);
    assert.ok(zip.file("[Content_Types].xml"));
  });

  test("a .zip the script made keeps the folders it asked for", async () => {
    const source = `import JSZip from "jszip";
      import { writeFile } from "node:fs/promises";
      export default async () => {
        const zip = new JSZip();
        zip.folder("Pläne");
        zip.file("Pläne/a.txt", "x");
        await writeFile("/workspace/paket.zip", await zip.generateAsync({ type: "uint8array" }));
      }`;
    const entries = await entriesOf(returned(await run(source), "/workspace/paket.zip"));
    assert.ok(entries.some((entry) => entry.name === "Pläne/"));
  });
});

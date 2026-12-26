-- 0403: the platform skill build-up-catalogue compares the office's catalogue of build-ups
-- with the composites of the open model and brings one in line with the other.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- build-up-catalogue: 10 files, revision 52d2d68fa9724b0cf0fc2b9e6943c1462ad6b2a5dd7e832146e3ce89d932ee0e
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'build-up-catalogue',
  $s_6faeb9e4$Comparing the office's catalogue of build-ups (walls, floors, roofs with their layers) with the model open in Archicad, bringing one in line with the other, or exporting it for the consultants?$s_6faeb9e4$,
  $s_85337f9e$# Build-up catalogue and open model

An office keeps its build-ups in a workbook or a PDF, each with an ID such as AW01 and its layers, and models with composites of its own making. The two drift apart unseen, and building physics and tender work from the wrong one. Here one run compares them layer by layer. Read `open-model` too: it says how a change to the model is proposed.

## Compare

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { check, overview } from "/workspace/skills/build-up-catalogue/scripts/build-ups.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => overview(await check({ read, file: "/workspace/in/<catalogue>.xlsx" }), { language: "de" })
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`. No catalogue in the chat: look among the files of the project, newest first, and say which one you took and its date. From a PDF read the table and give it as `rows`: a head, a row for each ID, its layers under it, each measure as written. The head of `check` in [`scripts/build-ups.js`](scripts/build-ups.js) says every option.

## Before you trust it

- `alike` are names taken for the same material, "Exterior plaster" for "Plaster". Read them: two that are different materials are a finding you have to add yourself. Names that mean the same and stand in the checklist as another material go into `materials`; ask when you are not sure.
- `unitAssumed`: the catalogue names no unit, and `unit` was told from the sizes. Say so.
- `skippedSheets` held no build-ups. When one should have, name its `columns`.
- `codeFrom` says whether the ID was read from the name of the composite or from the element ID. A structure without one shows as "without an ID", with the entry it `looksLike`: propose the match, and once the person agrees give it in `pairs`.
- The layers run from outside in and from the top down, in both. "The other way round" is a catalogue written the other way or a composite built the wrong way: ask which.

## What to say

First how many build-ups agree, then the checklist, the gravest first, each with what the catalogue and what the model says. Offer to light one up: `elementsOf(found, "AW02")` gives the GUIDs for `cad-change` `act: show`. `areas` is the net surface without openings, for walls on the side of the reference line. What the renovation filter hides is not counted. Which side is right is theirs to say: ask it once for all findings of a kind, not for each.

## Bring them in line

**The model follows the catalogue.** `const { change, builds, left } = correction(found, { codes: ["AW02"] })`: `change` goes to `cad-change` `act: preview` as it stands, with a title. Check and correct in one script, so that the elements are those of now.

- Archicad cannot take back a composite that was overwritten. So each comes as a new one and the elements move onto it; the old one stays in the project unused. Say so with the card, and that walls get thicker or thinner from their reference line.
- `left` says what is not in the card, and why. A layer without a measure needs one from the person: `measures`. A material the project lacks is matched in `materials`, with one of those under `near`.
- `builds` names materials taken as alike and an `assumedCore`: which layer is the core decides how walls join.
- A build-up nobody uses yet comes the same way, and `onto` gives it to elements, such as the selected ones.

**The catalogue follows the model.** `await writeCatalogue(found, { file: "/workspace/<name>.xlsx", project: "<project name>", language: "de", take: ["IW03"] })` writes a new workbook; their own file stays as it is. Ask before you `take`. A build-up taken over is to review again, and what stood there before moves to the sheet of changes with the date.

## Hand it on

The same `writeCatalogue` without `take` is the export: grouped, with the layers, the count and the area of each. `audience: "consultants"` leaves out notes, checklist and changes. Tell them how many findings are still open before it leaves the office. "Which wall has REI 90 and is under 40 cm?" is answered from `found.catalogue.entries`: values such as fire rating or U-value stand in `more`, by the title of their column.

Neither side follows the other by itself. Offer to look again after changes.$s_85337f9e$,
  $s_3f1ab0b0${"title":"Build-up catalogue and open model"}$s_3f1ab0b0$::jsonb,
  true, 'always', '52d2d68fa9724b0cf0fc2b9e6943c1462ad6b2a5dd7e832146e3ce89d932ee0e', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_43c16ea9$---
name: build-up-catalogue
description: Comparing the office's catalogue of build-ups (walls, floors, roofs with their layers) with the model open in Archicad, bringing one in line with the other, or exporting it for the consultants?
metadata:
  title: Build-up catalogue and open model
---

# Build-up catalogue and open model

An office keeps its build-ups in a workbook or a PDF, each with an ID such as AW01 and its layers, and models with composites of its own making. The two drift apart unseen, and building physics and tender work from the wrong one. Here one run compares them layer by layer. Read `open-model` too: it says how a change to the model is proposed.

## Compare

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { check, overview } from "/workspace/skills/build-up-catalogue/scripts/build-ups.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => overview(await check({ read, file: "/workspace/in/<catalogue>.xlsx" }), { language: "de" })
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`. No catalogue in the chat: look among the files of the project, newest first, and say which one you took and its date. From a PDF read the table and give it as `rows`: a head, a row for each ID, its layers under it, each measure as written. The head of `check` in [`scripts/build-ups.js`](scripts/build-ups.js) says every option.

## Before you trust it

- `alike` are names taken for the same material, "Exterior plaster" for "Plaster". Read them: two that are different materials are a finding you have to add yourself. Names that mean the same and stand in the checklist as another material go into `materials`; ask when you are not sure.
- `unitAssumed`: the catalogue names no unit, and `unit` was told from the sizes. Say so.
- `skippedSheets` held no build-ups. When one should have, name its `columns`.
- `codeFrom` says whether the ID was read from the name of the composite or from the element ID. A structure without one shows as "without an ID", with the entry it `looksLike`: propose the match, and once the person agrees give it in `pairs`.
- The layers run from outside in and from the top down, in both. "The other way round" is a catalogue written the other way or a composite built the wrong way: ask which.

## What to say

First how many build-ups agree, then the checklist, the gravest first, each with what the catalogue and what the model says. Offer to light one up: `elementsOf(found, "AW02")` gives the GUIDs for `cad-change` `act: show`. `areas` is the net surface without openings, for walls on the side of the reference line. What the renovation filter hides is not counted. Which side is right is theirs to say: ask it once for all findings of a kind, not for each.

## Bring them in line

**The model follows the catalogue.** `const { change, builds, left } = correction(found, { codes: ["AW02"] })`: `change` goes to `cad-change` `act: preview` as it stands, with a title. Check and correct in one script, so that the elements are those of now.

- Archicad cannot take back a composite that was overwritten. So each comes as a new one and the elements move onto it; the old one stays in the project unused. Say so with the card, and that walls get thicker or thinner from their reference line.
- `left` says what is not in the card, and why. A layer without a measure needs one from the person: `measures`. A material the project lacks is matched in `materials`, with one of those under `near`.
- `builds` names materials taken as alike and an `assumedCore`: which layer is the core decides how walls join.
- A build-up nobody uses yet comes the same way, and `onto` gives it to elements, such as the selected ones.

**The catalogue follows the model.** `await writeCatalogue(found, { file: "/workspace/<name>.xlsx", project: "<project name>", language: "de", take: ["IW03"] })` writes a new workbook; their own file stays as it is. Ask before you `take`. A build-up taken over is to review again, and what stood there before moves to the sheet of changes with the date.

## Hand it on

The same `writeCatalogue` without `take` is the export: grouped, with the layers, the count and the area of each. `audience: "consultants"` leaves out notes, checklist and changes. Tell them how many findings are still open before it leaves the office. "Which wall has REI 90 and is under 40 cm?" is answered from `found.catalogue.entries`: values such as fire rating or U-value stand in `more`, by the title of their column.

Neither side follows the other by itself. Offer to look again after changes.
$f_43c16ea9$, 'UTF8'), 4711, '43c16ea9d4e73775b6499d2356918c730fccc1049d7944a35060eac04a039746', true),
  ('scripts/build-ups.js', convert_to($f_e26ce6a7$import { readCatalogue } from "/workspace/skills/build-up-catalogue/scripts/catalogue.js";
import { codeAt } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { compared } from "/workspace/skills/build-up-catalogue/scripts/compare.js";
import { correctionOf } from "/workspace/skills/build-up-catalogue/scripts/correction.js";
import { byCode, readStructures } from "/workspace/skills/build-up-catalogue/scripts/model.js";
import { SAMPLE_ROWS, sampleModel } from "/workspace/skills/build-up-catalogue/scripts/sample.js";
import { lineOf, WORDS } from "/workspace/skills/build-up-catalogue/scripts/words.js";
import { takenOver, writeWorkbook } from "/workspace/skills/build-up-catalogue/scripts/workbook.js";

const LISTED = 40;

/**
 * Compares the catalogue with the open model. Everything else here takes what it answers.
 * read       answers cad-read for the project: (input) => result
 * file       the workbook with the catalogue, or `rows` from a PDF: arrays of cells, a head, a row for each ID, its layers under it
 * sheets, unit, columns   where the workbook is not understood by itself, see readCatalogue
 * codeFrom, pairs         where the model does not carry the IDs as expected, see byCode
 * materials  { "name in the catalogue": "building material of the model" } for names that mean the same
 */
export async function check({ read, codeFrom, pairs, materials = {}, ...source }) {
  const catalogue = await readCatalogue(source);
  const model = await readStructures(read);
  const coded = byCode(model, catalogue.entries, { codeFrom, pairs });
  return { catalogue, model, coded, materials, pairs, ...compared(catalogue, coded, model, materials) };
}

/** What the check found, short enough to read. `alike` are names of materials that were taken for the same. */
export function overview({ catalogue, model, coded, findings, alike }, { language = "en" } = {}) {
  const counts = {};
  for (const { what } of findings) counts[what] = (counts[what] ?? 0) + 1;
  return {
    catalogue: { buildUps: catalogue.entries.length, unit: catalogue.unit, ...(catalogue.unitAssumed ? { unitAssumed: true } : {}), ...(catalogue.skipped.length ? { skippedSheets: catalogue.skipped } : {}) },
    model: { elements: model.elements.length, codeFrom: coded.codeFrom, ...(model.hiddenByRenovation ? { hiddenByRenovation: model.hiddenByRenovation } : {}), ...(model.unreadable.length ? { unreadable: model.unreadable.slice(0, LISTED) } : {}) },
    counts, checklist: findings.slice(0, LISTED).map((one) => lineOf(one, WORDS[language], language)), ...(findings.length > LISTED ? { more: findings.length - LISTED } : {}),
    areas: coded.used.map(({ code, key, count, types, area, unmeasured }) => ({ code: catalogue.entries.find((entry) => entry.key === key)?.code ?? code, count, types, area, ...(unmeasured ? { unmeasured } : {}) })),
    alike,
  };
}

/** The GUIDs of the elements of an ID, or of a structure without one by its name, to light them up. */
export function elementsOf({ model, coded }, codeOrStructure) {
  const used = coded.used.find(({ key }) => key === codeAt(codeOrStructure)?.key);
  return used ? used.structures.flatMap(({ elements }) => elements.map(({ guid }) => guid)) : model.elements.filter(({ structure }) => structure.name === codeOrStructure).map(({ guid }) => guid);
}

export const correction = correctionOf;

/**
 * Writes the catalogue as a new workbook with the count and area of each build-up in the model.
 * take       the IDs whose layers the model gives, also such as the catalogue lacks: ["IW03", { code: "IW05", structure: "name in the model" }]
 * audience   "office" with notes, checklist and changes; "consultants" without them
 * on         the day it stands for, "2026-01-31"; left out, today. `words` replaces single words of `language`
 */
export async function writeCatalogue(found, { file, project, language = "en", take = [], audience = "office", on = new Date().toISOString().slice(0, 10), words = {} }) {
  if (!["office", "consultants"].includes(audience)) throw new Error('audience is "office" or "consultants".');
  const said = { ...WORDS[language], ...words };
  const { entries, history } = takenOver(found, take, said, language, on);
  const named = take.flatMap(({ code, structure }) => (found.coded.uncoded.some(({ structures }) => structures[0].structure.name === structure) ? [[structure, code]] : []));
  const coded = byCode(found.model, entries, { codeFrom: found.coded.codeFrom, pairs: { ...found.pairs, ...Object.fromEntries(named) } });
  const { findings } = take.length ? compared({ entries }, coded, found.model, found.materials) : found;
  await writeWorkbook({ file, project, entries, unit: found.catalogue.unit, coded: take.length ? coded : found.coded, findings, history: [...found.catalogue.history, ...history], audience, words: said, language, on });
  return { file, buildUps: entries.length, taken: history.map(({ code, what, before, after }) => ({ code, what, before, after })), open: findings.length };
}

export default async function () {
  const found = await check({ read: sampleModel(), rows: SAMPLE_ROWS });
  const written = await writeCatalogue(found, { file: "/workspace/Build-ups.xlsx", project: "Sample house", take: ["IW03"], on: "2026-01-31" });
  return { ...overview(found), correction: correction(found, { codes: ["AW01"] }), written };
}
$f_e26ce6a7$, 'UTF8'), 5368, 'e26ce6a717e61e1c33f50980ca4fab4d38b8d5fe074c9ebb4c507147f0c93680', true),
  ('scripts/catalogue.js', convert_to($f_4cfc9e99$import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { codeAt } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { SAMPLE_ROWS } from "/workspace/skills/build-up-catalogue/scripts/sample.js";
import { WORDS } from "/workspace/skills/build-up-catalogue/scripts/words.js";

const METRES = { mm: 0.001, cm: 0.01, m: 1 };
const SAME = 0.0005;
const TITLES = [
  ["area", /^(fläche|flaeche|area)\b/i],
  ["model", /^(im modell|in the model)$/i],
  ["total", /(gesamt|total|overall|summe).*(stärke|dicke|thickness|\bd\b)|^(gesamt|total|d[ ._]?ges\.?)\s*([[(].*)?$/i],
  ["thickness", /stärke|staerke|dicke|thickness|^[dst]\s*([[(/].*)?$|^[[(]?(cm|mm)[\])]?$/i],
  ["status", /^(status|freigabe|approval)/i],
  ["notes", /^(anmerk|bemerk|notiz|note|comment|hinweis|kommentar|remark)/i],
  ["material", /material|baustoff/i],
  ["layer", /schicht|\blayers?\b/i],
  ["name", /^(bezeichnung|name|benennung|bauteil|beschreibung|description|title|aufbau|build-?up)\b/i],
];
const SUM = /^(summe|gesamt|total|sum|∑|σ)\b|^(gesamtstärke|gesamtdicke)/i;
const VALUE_ROW = /^(u-?wert|u-?value|brandschutz|feuerwiderstand|brandverhalten|schallschutz|schalldämm|r'?w\b|l'?n|fire|sound)/i;
const ASIDE = /^(aufbauten\p{L}*|build-?ups?( catalogue)?$|projekt|project|stand|seite|page|quelle|source|legende|datum|date|as of|von (außen|aussen|innen|oben|unten)|from (outside|inside|top)|außen|aussen|innen|outside|inside)(?!\p{L})/iu;
const GROUP = /^((außen|aussen|innen|trenn|keller|brand)?w[aä]nde?|decken?|geschossdecken?|(flach|steil)?d[aä]ch(er)?|b(o|ö)den|fu(ß|ss)b(o|ö)den|(exterior|interior|external|internal)? ?walls?|floors?|roofs?|ceilings?|slabs?)\b/i;
const NUMBERED = /(^|[\s-])(nr|no|nummer|number|pos)\.?$|^#$/i;
const NO_MEASURE = /^([-–—?/]|var\.?|variabel|variable|n\.? ?b\.?|tbd|offen|nach (statik|bedarf))$/i;
const LOOSE = /^(ca\.?|~|≥|>=?|≤|<=?|mind(estens|\.)?|min\.?|max\.?|about|approx\.?)\s*/i;
const AT_LEAST = /^(≥|>|mind|min)/i;
const AT_MOST = /^(≤|<|max)/i;
const THICKEST = 5;
const BETWEEN = /\b(dazw\.?|dazwischen|zwischen|between)/i;
const STARTS_BETWEEN = /^\W*(dazw\.?|dazwischen|zwischen|between)/i;

const decimal = (text) => {
  const last = Math.max(text.lastIndexOf(","), text.lastIndexOf("."));
  return last < 0 ? Number(text) : Number(`${text.slice(0, last).replace(/[.,]/g, "")}.${text.slice(last + 1)}`);
};

/** A measure as metres: { value }, { range } or neither, with the `text` as written. `loose` is no fixed measure ("ca. 5", "16–20"). */
export function measured(raw, unit = "cm") {
  if (raw === null || raw === undefined || raw === "") return { value: null };
  if (raw instanceof Date) return { value: null, text: raw.toISOString().slice(0, 10), unread: "date" };
  if (typeof raw === "number") return raw * METRES[unit] > THICKEST ? { value: null, text: String(raw), unread: "text" } : { value: tidy(raw * METRES[unit]) };
  const text = String(raw).trim();
  if (NO_MEASURE.test(text)) return { value: null, text };
  const own = text.match(/(mm|cm|m)\s*$/i)?.[1].toLowerCase();
  const loose = LOOSE.test(text);
  const bare = text.replace(LOOSE, "").replace(/^d\s*=\s*/i, "").replace(/(mm|cm|m)\b/gi, "").replace(/\s+/g, "");
  const metres = (one) => tidy(decimal(one) * METRES[own ?? unit]);
  const number = "\\d+(?:[.,]\\d+)*";
  const [, times, each] = bare.match(new RegExp(`^(\\d+)[x×*](${number})$`, "i")) ?? [];
  if (times) return { value: tidy(Number(times) * metres(each)), ...(loose ? { loose, text } : {}) };
  const [, from, to] = bare.match(new RegExp(`^(${number})(?:[-–—]|bis|to)(${number})$`, "i")) ?? [];
  if (from) return { value: null, range: [metres(from), metres(to)], loose: true, text };
  const parts = bare.split("+");
  if (!parts.every((one) => new RegExp(`^${number}$`).test(one))) return { value: null, text, unread: "text" };
  const value = tidy(parts.reduce((sum, one) => sum + metres(one), 0));
  if (value > THICKEST) return { value: null, text, unread: "text" };
  if (AT_LEAST.test(text) || AT_MOST.test(text)) return { value: null, range: AT_LEAST.test(text) ? [value, THICKEST] : [0, value], loose, text };
  return { value, ...(loose ? { loose, text } : {}) };
}

export const tidy = (value) => Math.round(value * 1e6) / 1e6;
const valueOf = (value) => {
  if (value?.richText) return value.richText.map(({ text }) => text).join("").trim();
  if (value && typeof value === "object" && !(value instanceof Date)) return value.error ? null : valueOf(value.result ?? value.text ?? null);
  return typeof value === "string" ? value.trim() : value ?? null;
};
const unitIn = (text) => String(text ?? "").match(/(?:^|[^\p{L}])(mm|cm|m)(?![\p{L}²³0-9])/iu)?.[1].toLowerCase() ?? null;
const isText = (value) => typeof value === "string" && value !== "";
const filled = (cells) => cells.flatMap((value, at) => (value === null || value === undefined || value === "" ? [] : [at]));

/**
 * The build-ups of a catalogue: { entries, unit, unitAssumed, skipped, history }.
 * file      a workbook; or `rows`, the rows of a table taken from a PDF, as arrays of cells
 * sheets    only these sheets; `unit` "mm", "cm" or "m" where the catalogue names none
 * columns   where the heads are not understood: { thickness, total, layer, name, status, notes } with the head as written
 */
export async function readCatalogue({ file, rows, sheets, unit, columns = {} }) {
  const tables = rows ? [{ name: "", rows, formats: [] }] : await tablesOf(file, sheets);
  const own = Object.values(WORDS);
  const history = tables.filter(({ name }) => own.some((one) => one.changes === name)).flatMap(historyOf);
  const read = tables.filter(({ name }) => !own.some((one) => [one.changes, one.checklist].includes(name))).map((table) => tableOf(table, columns));
  const entries = read.flatMap((one) => one.entries);
  const skipped = read.filter((one) => !one.entries.length && one.rows).map(({ name, why }) => ({ sheet: name, why }));
  if (!entries.length) throw new Error(`No build-up was found${skipped.length ? ` in ${skipped.map(({ sheet }) => `"${sheet}"`).join(", ")}` : ""}. Name the columns in \`columns\`, or read the table yourself and give it as \`rows\`: a head, a row for each ID, its layers under it.`);
  const named = unit ?? read.map((one) => one.unit).find(Boolean) ?? null;
  const used = named ?? likelyUnit(entries);
  const bare = entries.some(({ total, layers }) => [total, ...layers].some((one) => one && one.raw !== null && !one.unit && !(isText(one.raw) && unitIn(one.raw)) && measured(one.raw).value !== null));
  const finished = entries.map((entry) => finish(entry, unit ?? null, used));
  return { entries: withParts(finished), unit: used, unitAssumed: !named && bare, skipped, history };
}

async function tablesOf(file, sheets) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile(file));
  const missing = (sheets ?? []).filter((name) => !workbook.getWorksheet(name));
  if (missing.length) throw new Error(`There is no sheet ${missing.join(", ")}. The workbook has ${workbook.worksheets.map(({ name }) => name).join(", ")}.`);
  return workbook.worksheets.filter(({ name, state }) => (sheets ? sheets.includes(name) : state === "visible")).map((sheet) => {
    const [rows, formats] = [[], []];
    sheet.eachRow((row) => {
      const [cells, units] = [[], []];
      row.eachCell((cell, column) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        cells[column - 1] = valueOf(cell.value);
        units[column - 1] = typeof cells[column - 1] === "number" ? unitIn(String(cell.numFmt ?? "").match(/"([^"]*)"/)?.[1]) : null;
      });
      rows.push(Array.from(cells, (value) => value ?? null));
      formats.push(units);
    });
    return { name: sheet.name, rows, formats };
  });
}

function historyOf({ rows }) {
  const head = rows.findIndex((cells) => cells.filter(isText).length >= 5);
  return rows.slice(head + 1).filter((cells) => cells[1]).map((cells) => ({ on: cells[0] instanceof Date ? cells[0].toISOString().slice(0, 10) : cells[0], code: cells[1], what: cells[2] ?? null, before: cells[3] ?? null, after: cells[4] ?? null }));
}

function headOf(cells, columns, codes) {
  const asked = Object.entries(columns);
  const found = { more: [] };
  let unit = null;
  cells.forEach((value, at) => {
    if (!isText(value) || at === codes || NUMBERED.test(value)) return;
    const slot = asked.find(([, title]) => title === value)?.[0] ?? (asked.length && Object.values(columns).some((title) => cells.includes(title)) ? null : TITLES.find(([, words]) => words.test(value))?.[0]);
    if (slot && found[slot] === undefined && !codeAt(value)) {
      found[slot] = at;
      if (slot === "thickness" || slot === "total") unit ??= unitIn(value);
    } else found.more.push([value, at]);
  });
  if (found.material !== undefined && found.layer !== undefined) found.more.push([cells[found.layer], found.layer]);
  found.layer = found.material ?? found.layer;
  if (found.thickness === undefined && found.total !== undefined && found.layer === undefined) [found.thickness, found.total] = [found.total, undefined];
  return found.thickness !== undefined && filled(cells).length > 1 && !cells.some((value) => typeof value === "number" || (isText(value) && measured(value).value)) ? { ...found, unit } : null;
}

function codeColumnOf(rows) {
  const counts = [];
  for (const cells of rows) cells.forEach((value, at) => { const code = codeAt(value); if (code && (!code.spaced || !code.rest)) counts[at] = (counts[at] ?? 0) + 1; });
  const most = Math.max(0, ...counts.filter(Boolean));
  return most ? counts.indexOf(most) : -1;
}

function tableOf({ name, rows, formats }, columns) {
  const at = codeColumnOf(rows);
  if (at < 0) return { name, entries: [], rows: rows.length, why: "no IDs" };
  const entries = [];
  let [head, unit, current, group, measures] = [null, null, null, null, false];
  const nested = rows.some((cells, index) => index && !codeAt(cells[at]) && filled(cells).length > 1 && rows.slice(0, index).some((one) => codeAt(one[at])) && !headOf(cells, columns, at) && !cells.some((text) => SUM.test(text)));
  rows.forEach((cells, index) => {
    const there = filled(cells);
    if (!there.length) return;
    const next = headOf(cells, columns, at);
    if (next) {
      [head, unit, measures] = [next, unit ?? next.unit, true];
      return;
    }
    const slots = head ?? guessed(cells, at);
    const cell = (slot) => (slots[slot] === undefined || slots[slot] === at ? null : cells[slots[slot]] ?? null);
    const measure = (slot) => ({ raw: cell(slot), unit: formats[index]?.[slots[slot]] ?? slots.unit ?? null });
    const more = Object.fromEntries((slots.more ?? []).filter(([title, column]) => cells[column] !== null && cells[column] !== undefined).map(([title, column]) => [title, cells[column]]));
    const code = codeAt(cells[at]);
    const layer = { name: String(cell("layer") ?? cell("name") ?? ""), ...measure("thickness"), more };

    if (code && current?.key === code.key && current.flat) return void current.layers.push(layer);
    if (code && current?.key === code.key && !current.layers.length && current.first.name) {
      Object.assign(current, { flat: true, name: code.rest, total: null, layers: [current.first, layer] });
      return;
    }
    if (code) {
      const inRow = cell("layer") !== null && (slots.name !== undefined || !nested);
      current = {
        key: code.key, prefix: code.prefix, code: code.code, name: code.rest || String(cell("name") ?? (inRow ? null : cell("layer")) ?? ""), group, sheet: name,
        status: cell("status"), notes: cell("notes"), more: inRow ? {} : more, first: layer, flat: inRow,
        total: slots.total !== undefined ? measure("total") : inRow ? null : measure("thickness"), layers: inRow ? [layer] : [],
      };
      entries.push(current);
      return;
    }
    const texts = there.map((column) => cells[column]).filter(isText);
    const [first] = texts;
    if (first && ASIDE.test(first) && there.length < 3) return;
    const below = rows.slice(index + 1).find((one) => filled(one).length && !headOf(one, columns, at));
    const leads = Boolean(below && codeAt(below[at]));
    if (there.length === 1 && first && (current && (!head || there[0] !== at) ? GROUP.test(first) && leads : GROUP.test(first) || leads)) return void (group = first);
    if (!current) return;
    if (texts.some((text) => SUM.test(text))) {
      current.total = current.total?.raw ? current.total : { ...measure("total").raw !== null ? measure("total") : measure("thickness") };
      return;
    }
    if (first && VALUE_ROW.test(first)) return void (current.more[first] = cells[there.at(-1)] === first ? "" : cells[there.at(-1)]);
    if (first && /^(anmerk|hinweis|note)/i.test(first)) return void (current.notes = [current.notes, first].filter(Boolean).join("; "));
    layer.name ||= texts.find((text) => text !== layer.raw && !/^\d+\.?$/.test(text)) ?? "";
    if (!layer.name && layer.raw === null) return;
    current.layers.push(layer);
  });
  if (entries.some(({ flat, first }) => flat && first.name)) for (const one of entries) if (!one.layers.length && one.first.name) Object.assign(one, one.total?.raw && one.name === one.first.name ? { name: "", total: null, layers: [one.first] } : {});
  const real = entries.filter(({ layers, total }) => layers.length || total?.raw);
  return real.length ? { name, entries, unit, rows: rows.length } : { name, entries: [], rows: rows.length, why: measures ? "no measures under the head" : "no column of measures" };
}

/** A row without a head above it: the measure is the cell that names its unit. */
function guessed(cells, at) {
  const thickness = cells.findIndex((value, column) => column !== at && isText(value) && unitIn(value) && measured(value).value !== null);
  const name = cells.reduce((best, value, column) => (column !== at && column !== thickness && isText(value) && !/^\d+\.?$/.test(value) && value.length > (cells[best]?.length ?? 0) ? column : best), -1);
  return { ...(thickness >= 0 ? { thickness } : {}), ...(name >= 0 ? { name } : {}), more: [] };
}

function likelyUnit(entries) {
  const bare = ({ raw, unit }) => (unit || (isText(raw) && unitIn(raw)) ? 0 : Number(measured(raw, "mm").value ?? 0) * 1000);
  const sizes = entries.map(({ total, layers }) => (total && bare(total)) || layers.reduce((sum, layer) => sum + bare(layer), 0)).filter(Boolean).sort((a, b) => a - b);
  const middle = sizes[Math.floor(sizes.length / 2)] ?? 40;
  return middle < 2 ? "m" : middle <= 120 ? "cm" : "mm";
}

function finish({ first, flat, total, layers, ...entry }, asked, used) {
  const metres = ({ raw, unit }) => measured(raw, asked ?? unit ?? used);
  const read = layers.map(({ name, more, ...one }) => ({ name, more, ...metres(one) }));
  const stated = total ? metres(total) : { value: null };
  const sumOf = (some) => (some.every(({ value }) => value !== null) ? tidy(some.reduce((sum, { value }) => sum + value, 0)) : null);
  const starts = read.filter(({ name }, index) => !(index && STARTS_BETWEEN.test(name)));
  const outside = read.filter(({ name }, index) => !(index && BETWEEN.test(name)));
  const fits = (some) => stated.value !== null && sumOf(some) !== null && Math.abs(sumOf(some) - stated.value) <= SAME;
  const counted = !fits(starts) && fits(outside) ? outside : starts;
  return { ...entry, layers: read.map((one) => (counted.includes(one) ? one : { ...one, within: true })), total: stated, sum: read.length ? sumOf(counted) : null };
}

/** An entry whose layers are all IDs is put together from those entries, and has their layers. */
function withParts(entries) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]).reverse());
  const prefixes = new Set(entries.map(({ prefix }) => prefix));
  return entries.map((entry) => {
    const codes = entry.layers.map(({ name }) => codeAt(name));
    const known = codes.filter((code) => code && code.key !== entry.key && byKey.get(code.key)?.layers.length);
    if (!known.length || !codes.every((code) => code && prefixes.has(code.prefix))) return entry;
    const parts = codes.map(({ key, code }) => ({ key, code, there: byKey.has(key) }));
    const layers = parts.flatMap(({ key }) => byKey.get(key)?.layers ?? []);
    const counted = layers.filter(({ within }) => !within);
    return { ...entry, parts, written: entry.layers, layers, sum: parts.every(({ there }) => there) && counted.every(({ value }) => value !== null) ? tidy(counted.reduce((sum, { value }) => sum + value, 0)) : null };
  });
}

export default async function () {
  const { entries, unit } = await readCatalogue({ rows: SAMPLE_ROWS });
  return { unit, entries: entries.map(({ code, name, total, sum, layers }) => ({ code, name, total: total.value, sum, layers: layers.length })) };
}
$f_4cfc9e99$, 'UTF8'), 16861, '4cfc9e99de2f0b838111b68a8207c3961653350c63bf730a8492e7da46a1ad02', true),
  ('scripts/codes.js', convert_to($f_cadeaa5c$const CODE = /^\s*(\p{L}{1,6})([\s._-]*)(\d{1,4})((?:\.\d{1,3})*)(\p{Ll}?)(?![\p{L}\p{N}/,]|\.\d|\s*(?:cm|mm|m|%|dB)\b)/u;
const FIRE = /^(REI|RE|EI|R|F|T|E|EW)$/;
const RATINGS = ["15", "30", "45", "60", "90", "120", "180"];
const PRODUCTS = /^(WLG|WLS|XPS|EPS|PUR|PIR|MW|GK|GKB|GKF|KLH|BSH|OSB|CEM|DN|C|S|HLZ|RW|DIN|EN)$/;

/** The ID a text begins with: `key` compares ("AW 1", "AW-01" and "aw01" are one), `code` is as written, `rest` what follows it. */
export function codeAt(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const found = text.match(CODE);
  if (!found) return null;
  const [whole, letters, gap, number, parts, letter] = found;
  const prefix = letters.toUpperCase();
  if (PRODUCTS.test(prefix) || (FIRE.test(prefix) && RATINGS.includes(number))) return null;
  return { key: `${prefix}${Number(number)}${parts}${letter}`, prefix, code: whole.trim(), rest: text.slice(whole.length).replace(/^[\s:–-]+/, "").trim(), spaced: /\s/.test(gap) && !/[._-]/.test(gap) };
}

export const natural = (left, right) => String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true, sensitivity: "base" });

const plain = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replaceAll("ß", "ss").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wordsOf = (text) => plain(text).split(" ").filter((word) => word.length > 2 && !/^\d+$/.test(word));
const endsIn = (word, other) => other.length >= 4 && word.length > other.length && word.endsWith(other);

/** Whether two names of a material mean the same: "same", "alike" when one is only the more exact wording, or null. `materials` maps a name of the catalogue to one of the model. */
export function sameMaterial(catalogue, model, materials = {}) {
  const [left, right] = [plain(materials[catalogue] ?? catalogue), plain(model)];
  if (left === right) return "same";
  if (materials[catalogue] !== undefined || !left || !right) return null;
  const [some, others] = [wordsOf(catalogue), wordsOf(model)];
  const shares = some.some((word) => others.some((other) => word === other || endsIn(word, other) || endsIn(other, word)));
  return shares ? "alike" : null;
}

export default async function () {
  return { codes: ["AW 01 Exterior wall", "iw-3", "RD02.1", "REI 90", "EPS 20", "AW 25 cm"].map((text) => codeAt(text)?.key ?? null), materials: [sameMaterial("Interior plaster", "Plaster"), sameMaterial("Concrete C25/30", "Concrete"), sameMaterial("Brick", "Concrete")] };
}
$f_cadeaa5c$, 'UTF8'), 2514, 'cadeaa5c7850303cd487db0edb4f2b4c7eba6a88bf9a8a8dd477537336114a53', true),
  ('scripts/compare.js', convert_to($f_ebd24696$import { codeAt, sameMaterial } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { tidy } from "/workspace/skills/build-up-catalogue/scripts/catalogue.js";

const SAME = 0.0005;
const APPROVED = /^(?!.*\b(nicht|not|noch|offen|pending|un)\b)(?!.*(unapproved|ungepr)).*(freigegeben|approved|released|geprüft|\bok\b|✓|✔)/i;
export const cm = (value) => (value === null || value === undefined ? null : Math.round(value * 10000) / 100);

const sameSize = (layer, skin) => (layer.value !== null ? Math.abs(layer.value - skin.value) <= SAME : layer.range ? skin.value >= layer.range[0] - SAME && skin.value <= layer.range[1] + SAME : null);

/** Layer for layer, from outside in or from the top down: what differs, and which skin of the model stands for which layer. */
export function layersApart(entry, skins, materials) {
  const layers = entry.layers.filter(({ within }) => !within);
  const cost = (layer, skin) => ({ same: 0, alike: 0.1 }[sameMaterial(layer.name, skin.name, materials)] ?? 1) + ({ true: 0, false: 0.4, null: 0.05 }[sameSize(layer, skin)]);
  const best = Array.from({ length: layers.length + 1 }, () => []);
  for (let row = layers.length; row >= 0; row -= 1) for (let column = skins.length; column >= 0; column -= 1) {
    const ways = [];
    if (row < layers.length && column < skins.length) ways.push([cost(layers[row], skins[column]) + best[row + 1][column + 1][0], "pair"]);
    if (row < layers.length) ways.push([0.9 + best[row + 1][column][0], "missing"]);
    if (column < skins.length) ways.push([0.9 + best[row][column + 1][0], "extra"]);
    best[row][column] = ways.length ? ways.reduce((least, way) => (way[0] < least[0] ? way : least)) : [0, "end"];
  }
  const pairs = [];
  for (let row = 0, column = 0; best[row][column][1] !== "end"; ) {
    const way = best[row][column][1];
    pairs.push({ layer: way === "extra" ? null : layers[row], skin: way === "missing" ? null : skins[column], at: row + 1 });
    if (way !== "extra") row += 1;
    if (way !== "missing") column += 1;
  }
  const differs = pairs.flatMap(({ layer, skin, at }) => {
    if (!skin) return [{ what: "layerMissing", at, layer: layer.name, catalogue: cm(layer.value), model: null, ...(layer.value === null ? { withoutMeasure: true } : {}) }];
    if (!layer) return [{ what: "layerExtra", at, layer: skin.name, catalogue: null, model: cm(skin.value) }];
    const sizes = { catalogue: cm(layer.value) ?? layer.text ?? null, model: cm(skin.value) };
    if (!sameMaterial(layer.name, skin.name, materials)) return [{ what: "material", at, layer: layer.name, modelLayer: skin.name, ...sizes }];
    return sameSize(layer, skin) === false ? [{ what: "thickness", at, layer: layer.name, ...sizes }] : [];
  });
  const alike = pairs.filter(({ layer, skin }) => layer && skin && sameMaterial(layer.name, skin.name, materials) === "alike").map(({ layer, skin }) => [layer.name, skin.name]);
  const order = differs.length && layers.length === skins.length ? turned(layers, skins, materials) : null;
  return { pairs, differs: order ? [{ what: order, catalogue: layers.map(({ name }) => name).join(", "), model: skins.map(({ name }) => name).join(", ") }] : differs, alike };
}

function turned(layers, skins, materials) {
  const fits = (layer, skin) => sameMaterial(layer.name, skin.name, materials) && sameSize(layer, skin) !== false;
  if (layers.every((layer, index) => fits(layer, skins[skins.length - 1 - index]))) return "reversed";
  const open = [...skins];
  return layers.every((layer) => { const at = open.findIndex((skin) => fits(layer, skin)); return at >= 0 && open.splice(at, 1); }) ? "order" : null;
}

/** The checklist, the gravest first: what differs, what stands in one only, what the catalogue leaves open. */
export function compared({ entries }, { used, uncoded, conflicts }, { composites }, materials) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]).reverse());
  const usedBy = new Map(used.map((one) => [one.key, one]));
  const amount = ({ count, types, area, unmeasured }) => ({ count, types, area, ...(unmeasured ? { unmeasured } : {}) });
  const findings = [];
  const alike = new Map();
  const add = (what, code, more = {}) => findings.push({ what, code, ...more });

  for (const one of used) {
    const entry = byKey.get(one.key);
    if (!entry) { add("missingInCatalogue", one.code, { ...amount(one), structures: one.structures.map(({ structure }) => structure.name) }); continue; }
    if (one.structures.filter(({ structure }) => structure.layers).length > 1) add("severalInModel", entry.code, { ...amount(one), structures: one.structures.map(({ structure, elements }) => ({ name: structure.name, cm: cm(structure.total), count: elements.length })) });
    for (const { structure, elements } of one.structures) {
      const about = { structure: structure.name, count: elements.length };
      if (!structure.layers) { add(structure.kind === "profile" ? "profile" : "tapered", entry.code, about); continue; }
      const sum = entry.sum ?? entry.total.value;
      const total = sum !== null && Math.abs(sum - structure.total) > SAME ? { catalogue: cm(sum), model: cm(structure.total) } : null;
      const apart = entry.layers.length ? layersApart(entry, structure.layers, materials) : { differs: [], alike: [] };
      for (const pair of apart.alike) alike.set(pair.join("|"), pair);
      if (total || apart.differs.length) add("differs", entry.code, { ...about, ...(total ? { total } : {}), layers: apart.differs });
    }
  }
  for (const { id, name, guid } of conflicts) {
    const known = findings.find((one) => one.what === "idAndName" && one.id === id.code && one.name === name.code);
    if (known) known.guids.push(guid);
    else add("idAndName", name.code, { id: id.code, name: name.code, guids: [guid] });
  }
  const usedParts = new Set(entries.flatMap(({ parts }) => (parts ?? []).map(({ key }) => key)));
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.key)) { add("twice", entry.code); continue; }
    seen.add(entry.key);
    for (const { code, there } of entry.parts ?? []) if (!there) add("partMissing", entry.code, { part: code });
    if (!entry.layers.length) add("withoutLayers", entry.code);
    if (!entry.parts) {
      const open = entry.layers.filter(({ value }) => value === null);
      const one = usedBy.get(entry.key)?.structures[0]?.structure;
      const beside = one?.layers && open.length ? layersApart(entry, one.layers, materials).pairs : [];
      for (const layer of open) {
        const skin = beside.find((pair) => pair.layer === layer)?.skin;
        const rest = entry.layers.filter((other) => other !== layer && !other.within);
        const left = open.length === 1 && entry.total.value !== null && !layer.within && rest.every(({ value }) => value !== null) ? tidy(entry.total.value - rest.reduce((sum, { value }) => sum + value, 0)) : null;
        add(layer.range ? "range" : layer.unread ? "unread" : "withoutMeasure", entry.code, { layer: layer.name, ...(layer.text ? { catalogue: layer.text } : {}), ...(skin ? { model: cm(skin.value) } : {}), ...(left > 0 ? { toTheTotal: cm(left) } : {}) });
      }
      for (const layer of entry.layers) if (layer.loose && layer.value !== null) add("notFixed", entry.code, { layer: layer.name, catalogue: layer.text });
    }
    if (entry.total.value !== null && entry.sum !== null && Math.abs(entry.total.value - entry.sum) > SAME) add("sum", entry.code, { catalogue: cm(entry.total.value), layers: cm(entry.sum) });
    if (!usedBy.has(entry.key) && !entry.parts && !usedParts.has(entry.key)) {
      const there = composites.find(({ name }) => codeAt(name)?.key === entry.key);
      add("notInModel", entry.code, there ? { structure: there.name } : {});
    }
  }
  for (const entry of entries) if (!usedBy.has(entry.key) && usedParts.has(entry.key) && !entry.parts) add("notInModel", entry.code, { usedIn: entries.filter(({ parts }) => parts?.some(({ key }) => key === entry.key)).map(({ code }) => code) });
  if (entries.some(({ status }) => status)) {
    const open = entries.filter(({ status }) => !APPROVED.test(String(status ?? "")));
    if (open.length) add("notApproved", null, { codes: open.map(({ code, status }) => ({ code, status })) });
  }
  for (const one of uncoded) {
    const [{ structure }] = one.structures;
    const looksLike = structure.layers ? entries.filter((entry) => entry.layers.length && !layersApart(entry, structure.layers, materials).differs.length).map(({ code }) => code) : [];
    add(structure.kind === "composite" ? "withoutId" : "plain", null, { structure: structure.name, cm: cm(structure.total), ...amount(one), ...(looksLike.length ? { looksLike } : {}) });
  }
  const rank = ["differs", "severalInModel", "missingInCatalogue", "idAndName", "twice", "sum", "withoutMeasure", "range", "unread", "notFixed", "withoutLayers", "partMissing", "withoutId", "profile", "tapered", "notApproved", "notInModel", "plain"];
  return { findings: findings.map((one, index) => [one, index]).sort(([a, i], [b, j]) => rank.indexOf(a.what) - rank.indexOf(b.what) || i - j).map(([one]) => one), alike: [...alike.values()] };
}

export default async function () {
  const layers = [{ name: "Plaster", value: 0.02 }, { name: "Mineral wool", value: 0.16 }, { name: "Concrete", value: 0.2 }];
  const skins = [{ name: "Plaster", value: 0.02 }, { name: "Mineral wool", value: 0.18 }, { name: "Concrete", value: 0.2 }];
  return { thicker: layersApart({ layers }, skins).differs, reversed: layersApart({ layers: [...layers].reverse() }, layers).differs };
}
$f_ebd24696$, 'UTF8'), 9600, 'ebd2469641b1d6aeb0a8e43c963422fdec851d4f27adac7da27fd9f148942cc9', true),
  ('scripts/correction.js', convert_to($f_faf20f49$import { codeAt, sameMaterial } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { tidy } from "/workspace/skills/build-up-catalogue/scripts/catalogue.js";
import { cm, layersApart } from "/workspace/skills/build-up-catalogue/scripts/compare.js";

const PER_CARD = 500;
const NAME = "Construction_CompositeName";

/**
 * The change for cad-change that gives the model the build-ups of the catalogue, with what it leaves out and why. A composite keeps
 * its name for good, so each corrected build-up comes as a new composite and the elements move onto it.
 * codes       the IDs to correct or to bring into the model
 * names       a name for the new composite by ID, beginning with it; left out, the ID with the catalogue's name, and the thickness where that name is taken
 * measures    what a layer without a fixed measure gets, in cm: { DE01: { "Impact sound insulation": 3 } }; null leaves the layer out
 * onto        by ID, the GUIDs of elements that shall get a build-up they do not have yet
 */
export function correctionOf({ catalogue, model, coded, materials = {} }, { codes, names = {}, measures = {}, onto = {} }) {
  const entries = new Map(catalogue.entries.map((entry) => [entry.key, entry]).reverse());
  const taken = new Set(model.composites.map(({ name }) => name));
  const [compositeDataArray, sets, builds, left] = [[], [], [], []];
  const wanted = (given, code) => Object.entries(given).find(([name]) => codeAt(name)?.key === codeAt(code)?.key)?.[1];

  for (const code of codes) {
    const entry = entries.get(codeAt(code)?.key);
    if (!entry) throw new Error(`The catalogue has no ${code}.`);
    const own = wanted(measures, entry.code) ?? {};
    const stray = Object.keys(own).filter((name) => !entry.layers.some((layer) => layer.name === name));
    if (stray.length) throw new Error(`measures: ${entry.code} has no layer ${stray.join(", ")}. It has ${entry.layers.map(({ name }) => name).join(", ")}.`);
    const layers = entry.layers.filter(({ within, name }) => !within && own[name] !== null).map((layer) => (own[layer.name] === undefined ? layer : { name: layer.name, value: tidy(own[layer.name] / 100), more: layer.more }));
    const used = coded.used.find(({ key }) => key === entry.key);
    const open = layers.filter(({ value, loose }) => !value || loose);
    if (open.length) { left.push({ code: entry.code, reason: "no fixed measure", layers: open.map(({ name }) => name) }); continue; }
    if (layers.length < 2) { left.push({ code: entry.code, reason: layers.length ? "one layer: set material and thickness of the elements themselves" : "no layers" }); continue; }

    const wrong = (used?.structures ?? []).filter(({ structure }) => structure.layers && layersApart({ layers }, structure.layers, materials).differs.length);
    for (const { structure, elements } of (used?.structures ?? []).filter(({ structure }) => !structure.layers)) left.push({ code: entry.code, reason: structure.kind === "profile" ? "drawn as a profile" : "thickness changes along the element", structure: structure.name, count: elements.length });
    const all = [...new Set([...wrong.flatMap(({ elements }) => elements.map(({ guid }) => guid)), ...(wanted(onto, entry.code) ?? [])])];
    const guids = all.slice(0, PER_CARD - sets.reduce((sum, one) => sum + one.guids.length, 0));
    if (all.length > guids.length) left.push({ code: entry.code, reason: "one card holds 500 elements: the rest comes with the next one", count: all.length - guids.length });
    if (all.length && !guids.length) continue;
    const fitting = model.composites.find((one) => codeAt(one.name)?.key === entry.key && !layersApart({ layers }, one.layers, materials).differs.length);
    const there = fitting ?? used?.structures.find(({ structure }) => structure.layers)?.structure;
    if (!guids.length && there) { left.push({ code: entry.code, reason: "the model has it already", structure: there.name }); continue; }

    const before = wrong.find(({ structure }) => structure.kind === "composite")?.structure ?? model.composites.find(({ name }) => codeAt(name)?.key === entry.key) ?? null;
    let name = fitting?.name;
    if (!fitting) {
      const skins = skinsOf(layers, before, model, materials);
      if (skins.missing.length) { left.push({ code: entry.code, reason: "no such building material in the project", layers: skins.missing }); continue; }
      name = freeName(wanted(names, entry.code), entry, layers, taken);
      const kinds = new Set([...(before?.usedWith ?? []), ...typesOf(guids, model), ...(before || guids.length ? [] : ["Wall", "Slab", "Roof", "Shell"])]);
      compositeDataArray.push({ name, useWith: [...kinds], skins: skins.skins, separators: separatorsOf(before, layers.length, model) });
      taken.add(name);
      builds.push({ code: entry.code, name, before: before?.name ?? null, cm: cm(layers.reduce((sum, { value }) => sum + value, 0)), elements: guids.length, materials: skins.alike, ...(skins.assumedCore ? { assumedCore: skins.assumedCore } : {}) });
    } else builds.push({ code: entry.code, name, before: before?.name ?? null, elements: guids.length, stood: true });
    if (guids.length) sets.push({ property: NAME, value: name, guids });
  }
  return {
    change: { ...(compositeDataArray.length ? { steps: [{ command: "attributes_create_composites", params: { compositeDataArray } }] } : {}), ...(sets.length ? { sets } : {}) },
    builds, left,
  };
}

const typesOf = (guids, { elements }) => { const all = new Set(guids); return elements.filter(({ guid }) => all.has(guid)).map(({ type }) => type); };

function freeName(asked, entry, layers, taken) {
  if (asked && codeAt(asked)?.key !== entry.key) throw new Error(`names: "${asked}" has to begin with ${entry.code}, or the next check does not find it.`);
  if (asked && taken.has(asked)) throw new Error(`names: the project has a composite "${asked}" already.`);
  if (asked) return asked;
  const name = [entry.code, entry.name].filter(Boolean).join(" ");
  const sized = `${name} ${cm(layers.reduce((sum, { value }) => sum + value, 0))} cm`;
  const free = [name, sized].find((one) => !taken.has(one));
  if (free) return free;
  let number = 2;
  while (taken.has(`${sized} (${number})`)) number += 1;
  return `${sized} (${number})`;
}

/** Each layer keeps material, pen and role of the skin it replaces; a new one takes them from where the project uses its material. */
function skinsOf(layers, before, model, materials) {
  const beside = before ? layersApart({ layers }, before.layers, materials).pairs : [];
  const everywhere = model.composites.flatMap(({ layers: all }) => all);
  const [missing, alike] = [[], []];
  const skins = layers.map((layer) => {
    const skin = beside.find((pair) => pair.layer === layer)?.skin;
    const kept = skin && sameMaterial(layer.name, skin.name, materials) ? skin.name : null;
    const of = (how) => model.materials.filter(({ name }) => sameMaterial(layer.name, name, materials) === how);
    const [same] = of("same");
    const near = of("alike");
    const name = same?.name ?? kept ?? (near.length === 1 ? near[0].name : null);
    if (!name) { missing.push({ layer: layer.name, ...(near.length ? { near: near.slice(0, 6).map((one) => one.name) } : {}) }); return null; }
    if (!same) alike.push([layer.name, name]);
    const like = kept === name ? skin : everywhere.find((one) => one.name === name);
    return { material: model.materials.find((one) => one.name === name), core: like?.core ?? false, finish: like?.finish ?? false, pen: like?.pen ?? everywhere[0]?.pen ?? 1, value: layer.value };
  });
  if (missing.length) return { missing };
  let assumedCore = null;
  if (!skins.some(({ core }) => core)) {
    const thickest = skins.reduce((most, one) => (one.value > most.value ? one : most));
    [thickest.core, thickest.finish, assumedCore] = [true, false, thickest.material.name];
  }
  return { missing, alike, assumedCore, skins: skins.map(({ material, core, finish, pen, value }) => ({ type: core ? "Core" : finish ? "Finish" : "Other", buildingMaterialId: { attributeId: { guid: material.guid } }, framePen: pen, thickness: value })) };
}

function separatorsOf(before, count, { composites, line }) {
  const lines = (before ?? composites[0])?.lines ?? [];
  const [outside, inside, between] = [lines[0], lines.at(-1), lines.length > 2 ? lines[1] : lines[0]];
  return Array.from({ length: count + 1 }, (_, index) => {
    const one = index === 0 ? outside : index === count ? inside : between;
    return one ? { lineTypeId: one.lineId, linePen: one.linePenIndex } : { lineTypeId: { attributeId: { guid: line } }, linePen: 1 };
  });
}

export default async function () {
  return freeName(null, { key: "AW1", code: "AW01", name: "Wall" }, [{ value: 0.4 }], new Set(["AW01 Wall"]));
}
$f_faf20f49$, 'UTF8'), 8797, 'faf20f49348e3c89b9de10e072752ea1a6c12eeb0a3968da838463b2ba70070d', true),
  ('scripts/model.js', convert_to($f_7fd15bdb$import { codeAt } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { SAMPLE_ROWS, sampleModel } from "/workspace/skills/build-up-catalogue/scripts/sample.js";
import { readCatalogue, tidy } from "/workspace/skills/build-up-catalogue/scripts/catalogue.js";

const BATCH = 500;
const FLOOR_PLAN = [{ databaseId: { guid: "d5d16dd4-093f-4674-895d-410d634d8c7e" } }];
const SURFACE = { Wall: "referenceSideSurface", Slab: "topSurface", Roof: "topSurface", Shell: "referenceSideSurface" };
const KINDS = Object.keys(SURFACE);
const HIDDEN = /\p{C}/gu;
const LIKE_AN_ID = /^\p{L}{2,4}[._-]?\d{2,3}/u;

/** What the walls, slabs, roofs and shells of the open model are made of. `read` takes the input of cad-read beside the project id and answers its result. */
export async function readStructures(read) {
  const call = async (name, args, list) => {
    const found = [];
    for (let page = await read({ view: "call", name, arguments: args }); ; page = await read({ view: "call", name, arguments: args, pageToken: page.nextPageToken })) {
      found.push(...page.answer[list]);
      if (!page.nextPageToken) return found;
    }
  };
  const inBatches = async (all, name, list, argumentsOf) => {
    const found = [];
    for (let start = 0; start < all.length; start += BATCH) {
      const part = all.slice(start, start + BATCH);
      const answer = await call(name, argumentsOf(part), list);
      if (answer.length !== part.length) throw new Error(`${name} answered for ${answer.length} of ${part.length}: a comparison from it would be wrong.`);
      found.push(...answer);
    }
    return found;
  };
  const listed = async (filters) => {
    const rows = [];
    for (let total = 1; rows.length < total; ) {
      const { answer } = await read({ view: "call", name: "elements_get_element_table", arguments: { columns: [{ field: "ElementType" }], databases: FLOOR_PLAN, filter: { types: KINDS }, ...(filters ? { filters } : {}), offset: rows.length, limit: 5000 } });
      total = answer.rows.length ? answer.totalRowCount : 0;
      rows.push(...answer.rows);
    }
    return rows;
  };
  const attributes = async (attributeType) => new Map((await call("attributes_get_attributes_by_type", { attributeType }, "attributes")).filter(({ attributeId }) => attributeId).map(({ attributeId, name }) => [attributeId.guid.toUpperCase(), { guid: attributeId.guid, name: name.replace(HIDDEN, "").trim() }]));

  const [materials, profiles, known] = [await attributes("BuildingMaterial"), await attributes("Profile"), await attributes("Composite")];
  const described = await inBatches([...known.values()], "attributes_get_composite_attributes", "attributes", (part) => ({ attributeIds: part.map(({ guid }) => ({ attributeId: { guid } })) }));
  const composites = new Map([...known.keys()].flatMap((key, index) => {
    const one = described[index].compositeAttribute;
    if (!one) return [];
    const layers = one.compositeSkins.map(({ compositeSkin: skin }) => ({
      name: materials.get(skin.buildingMaterialId.attributeId?.guid.toUpperCase())?.name ?? "", value: tidy(skin.thickness), core: skin.isCore, finish: skin.isFinish, pen: skin.framePenIndex ?? 1,
    }));
    return [[key, { kind: "composite", name: known.get(key).name, total: tidy(one.totalThickness), layers, usedWith: one.useWith, lines: one.compositeLines.map(({ compositeLine }) => compositeLine) }]];
  }));

  const line = composites.size ? null : [...(await attributes("Line")).values()][0]?.guid ?? null;
  const [drawn, all] = [await listed(["IsVisibleByRenovation"]), await listed()];
  const guids = drawn.map(([guid]) => guid);
  const elementsOf = (part) => ({ elements: part.map((guid) => ({ elementId: { guid } })) });
  const details = await inBatches(guids, "elements_get_details_of_elements", "detailsOfElements", (part) => ({ ...elementsOf(part), fields: ["type", "id", "floorIndex", "details"] }));
  const quantities = await inBatches(guids, "elements_get_quantities_of_elements", "quantitiesOfElements", elementsOf);

  const elements = [];
  const unreadable = [];
  drawn.forEach(([guid, type], index) => {
    const { id, floorIndex: story, details: own } = details[index];
    const structure = own && !own.error ? structureOf(own, { composites, materials, profiles }) : null;
    if (!structure) return void unreadable.push({ guid, type, id: id || null });
    const area = quantities[index].quantities?.[SURFACE[type]];
    elements.push({ guid, type, id: id || "", story, structure, area: Number.isFinite(area) ? area : null });
  });
  return { elements, composites: [...composites.values()], materials: [...materials.values()], line, unreadable, hiddenByRenovation: all.length - drawn.length };
}

function structureOf(own, { composites, materials, profiles }) {
  const at = (reference, all) => all.get(own[reference]?.guid?.toUpperCase());
  const [composite, profile, material] = [at("compositeId", composites), at("profileId", profiles), at("buildingMaterialId", materials)];
  if (composite) return { key: `composite ${composite.name}`, ...composite };
  if (profile) return { key: `profile ${profile.name}`, kind: "profile", name: profile.name, total: null, layers: null };
  if (!material) return null;
  const [begin, end] = [own.begThickness ?? own.thickness, own.endThickness ?? own.begThickness ?? own.thickness];
  if (!Number.isFinite(begin)) return null;
  const total = Math.abs(begin - end) < 0.0005 ? tidy(begin) : null;
  return { key: `material ${material.name} ${tidy(begin)} ${tidy(end)}`, kind: "material", name: material.name, total, layers: total === null ? null : [{ name: material.name, value: total, core: true }] };
}

/**
 * The structures of the model by the ID of the catalogue: { used, uncoded, conflicts, codeFrom }.
 * `codeFrom` "name" takes the ID from the name of the composite, "id" from the element ID; left out, whichever carries more IDs of the catalogue.
 * `pairs` gives a structure without an ID one, by its name: { "Brick wall insulated": "AW03" }.
 */
export function byCode({ elements }, entries, { codeFrom, pairs = {} } = {}) {
  const known = new Set(entries.map(({ key }) => key));
  const prefixes = new Set(entries.map(({ prefix }) => prefix));
  const paired = new Map(Object.entries(pairs).map(([name, code]) => {
    const key = codeAt(code)?.key;
    if (!known.has(key)) throw new Error(`pairs: the catalogue has no ${code}.`);
    if (!elements.some(({ structure }) => structure.name === name)) throw new Error(`pairs: no element of the model is made of "${name}".`);
    return [name, key];
  }));
  const codeOf = (text, isName) => {
    const code = codeAt(text);
    return code && (known.has(code.key) || (!code.spaced && (prefixes.has(code.prefix) || (isName && LIKE_AN_ID.test(code.code))))) ? code : null;
  };
  const rows = elements.map((element) => ({ element, name: element.structure.kind === "material" ? null : codeOf(element.structure.name, true), id: codeOf(element.id) }));
  const ids = rows.flatMap(({ id }) => id ?? []);
  const repeats = ids.length >= 2 * new Set(ids.map(({ key }) => key)).size;
  const score = (source) => rows.filter((row) => row[source] && known.has(row[source].key)).length;
  const first = codeFrom ?? (score("id") > score("name") && repeats ? "id" : "name");
  const second = codeFrom ? null : first === "id" ? "name" : repeats ? "id" : null;

  const [used, uncoded, conflicts] = [new Map(), new Map(), []];
  for (const row of rows) {
    const { element } = row;
    const own = paired.get(element.structure.name);
    const code = own ? { key: own, code: null } : row[first] ?? (second && row[second]);
    if (!own && repeats && row.id && row.name && row.id.key !== row.name.key) conflicts.push({ guid: element.guid, type: element.type, id: row.id, name: row.name, structure: element.structure.name });
    const [into, key] = code ? [used, code.key] : [uncoded, element.structure.key];
    if (!into.has(key)) into.set(key, { key, code: code?.code ?? null, structures: new Map() });
    const { structures } = into.get(key);
    if (!structures.has(element.structure.key)) structures.set(element.structure.key, { structure: element.structure, elements: [] });
    structures.get(element.structure.key).elements.push(element);
  }
  const listed = (groups) => [...groups.values()].map(({ structures, ...one }) => ({ ...one, structures: [...structures.values()].sort((a, b) => b.elements.length - a.elements.length), ...amounts([...structures.values()].flatMap(({ elements: some }) => some)) }));
  return { used: listed(used), uncoded: listed(uncoded), conflicts, codeFrom: first };
}

export function amounts(elements) {
  const types = {};
  for (const { type } of elements) types[type] = (types[type] ?? 0) + 1;
  const measuredOnes = elements.filter(({ area }) => area !== null);
  return { count: elements.length, types, area: measuredOnes.length ? Math.round(measuredOnes.reduce((sum, { area }) => sum + area, 0) * 100) / 100 : null, ...(measuredOnes.length < elements.length ? { unmeasured: elements.length - measuredOnes.length } : {}) };
}

export default async function () {
  const { entries } = await readCatalogue({ rows: SAMPLE_ROWS });
  const { used, uncoded, codeFrom } = byCode(await readStructures(sampleModel()), entries);
  return { codeFrom, used: used.map(({ key, count, area }) => ({ key, count, area })), uncoded: uncoded.map(({ key, count }) => ({ key, count })) };
}
$f_7fd15bdb$, 'UTF8'), 9422, '7fd15bdb12c14f50d9be2b02039d2f236c229f0ddf2d8b173d6ff78b7572c860', true),
  ('scripts/sample.js', convert_to($f_882a4f9b$const id = (letter, number) => `${letter}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

export const SAMPLE_ROWS = [
  ["Code", "Thickness (cm)", "Name", "Status", "Notes"],
  ["Exterior walls"],
  ["AW01", 40, "Exterior wall, rendered", "approved", "U 0.17"],
  [null, 2, "Exterior plaster"], [null, 16, "Mineral wool"], [null, 20, "Concrete C25/30"], [null, 2, "Interior plaster"],
  ["Interior walls"],
  ["IW01", 15, "Partition", "approved"],
  [null, 1.5, "Plaster"], [null, 12, "Brick"], [null, 1.5, "Plaster"],
  ["Floors"],
  ["DE01", 40, "Floor slab", "in review"],
  [null, 7, "Screed"], [null, null, "Impact sound insulation"], [null, 30, "Concrete"],
];

const MATERIALS = ["Plaster", "Mineral wool", "Concrete", "Brick", "Screed", "Impact sound insulation"].map((name, index) => ({ guid: id("A", index + 1), name }));
const composite = (number, name, layers, useWith) => ({ guid: id("C", number), name, layers, useWith });
const COMPOSITES = [
  composite(1, "AW01 Exterior wall", [["Plaster", 0.02], ["Mineral wool", 0.18], ["Concrete", 0.2, true], ["Plaster", 0.02]], ["Wall"]),
  composite(2, "IW01 Partition", [["Plaster", 0.015], ["Brick", 0.12, true], ["Plaster", 0.015]], ["Wall"]),
  composite(3, "IW03 Shaft wall", [["Plaster", 0.015], ["Brick", 0.1, true]], ["Wall"]),
  composite(4, "DE01 Floor slab", [["Screed", 0.07], ["Impact sound insulation", 0.03], ["Concrete", 0.3, true]], ["Slab"]),
];
const element = (number, type, composite, area, own = "") => ({ guid: id(type === "Wall" ? "B" : "D", number), type, id: own, details: { structureType: "Composite", compositeId: { guid: composite.guid }, ...(type === "Wall" ? { begThickness: 0.2, endThickness: 0.2 } : { thickness: 0.4 }) }, area });

export const sampleElements = (composites = COMPOSITES) => [
  element(1, "Wall", composites[0], 24.5), element(2, "Wall", composites[0], 31.25), element(3, "Wall", composites[1], 12), element(4, "Wall", composites[2], 8), element(5, "Slab", composites[3], 96),
];

/** Answers like cad-read on a small model, to try the scripts without Archicad. */
export function sampleModel({ elements = sampleElements(), composites = COMPOSITES, materials = MATERIALS, profiles = [] } = {}) {
  const guidOf = (name) => materials.find((one) => one.name === name).guid;
  const byGuid = new Map(elements.map((one) => [one.guid, one]));
  const attributes = { BuildingMaterial: materials, Composite: composites, Profile: profiles, Line: [{ guid: id("F", 1), name: "Solid" }] };
  const line = { compositeLine: { lineId: { attributeId: { guid: id("F", 1) } }, linePenIndex: 3 } };
  const calls = {
    attributes_get_attributes_by_type: ({ attributeType }) => ({ attributes: attributes[attributeType].map(({ guid, name }, index) => ({ attributeId: { guid }, index: index + 1, name })) }),
    attributes_get_composite_attributes: ({ attributeIds }) => ({ attributes: attributeIds.map(({ attributeId }) => {
      const { guid, name, layers, useWith } = composites.find((one) => one.guid === attributeId.guid);
      const skins = layers.map(([material, thickness, isCore = false]) => ({ compositeSkin: { buildingMaterialId: { attributeId: { guid: guidOf(material) } }, framePenIndex: 5, thickness, isCore, isFinish: false } }));
      return { compositeAttribute: { attributeId: { guid }, name, totalThickness: layers.reduce((sum, [, one]) => sum + one, 0), useWith, compositeSkins: skins, compositeLines: Array(layers.length + 1).fill(line) } };
    }) }),
    elements_get_element_table: ({ filter, filters = [], offset, limit }) => {
      const found = elements.filter(({ type, demolished }) => filter.types.includes(type) && !(demolished && filters.includes("IsVisibleByRenovation")));
      return { rows: found.slice(offset, offset + limit).map(({ guid, type }) => [guid, type]), totalRowCount: found.length };
    },
    elements_get_details_of_elements: ({ elements: asked }) => ({ detailsOfElements: asked.map(({ elementId }) => { const { type, id, details } = byGuid.get(elementId.guid); return { type, id, floorIndex: 0, details }; }) }),
    elements_get_quantities_of_elements: ({ elements: asked }) => ({ quantitiesOfElements: asked.map(({ elementId }) => { const { type, area } = byGuid.get(elementId.guid); return { quantities: area === undefined ? {} : { [type === "Wall" ? "referenceSideSurface" : "topSurface"]: area } }; }) }),
  };
  return async ({ name, arguments: args }) => ({ answer: structuredClone(calls[name](args)), nextPageToken: null });
}

export default async function () {
  return { elements: sampleElements().length, composites: COMPOSITES.length };
}
$f_882a4f9b$, 'UTF8'), 4613, '882a4f9b1bb7163f625cc22b50d11c950c00982427c35539ae74e116b1fd9b36', true),
  ('scripts/words.js', convert_to($f_d5a2b1b8$/** The words of the sheets by language; `words` of writeCatalogue replaces any of them. Each finding is [what it is, the catalogue's side, the model's side]. */
const list = (all) => all.filter((one) => one !== null && one !== undefined && one !== "").join(", ");

export const WORDS = {
  en: {
    catalogue: "Build-ups", checklist: "Checklist", changes: "Changes", asOf: "As of", other: "Other", fromModel: "From the model", toReview: "To review",
    code: "ID", thickness: "Thickness (cm)", name: "Name", status: "Status", notes: "Notes", inModel: "In the model", area: "Area (m²)",
    number: "No.", finding: "Finding", inCatalogue: "Catalogue", model: "Model", on: "Date", before: "Before", after: "After", added: "Added from the model", changed: "Layers taken from the model",
    kinds: { Wall: ["wall", "walls"], Slab: ["slab", "slabs"], Roof: ["roof", "roofs"], Shell: ["shell", "shells"] },
    groups: { Wall: "Walls", Slab: "Slabs", Roof: "Roofs", Shell: "Roofs" },
    say: {
      layerMissing: "missing in the model", layerExtra: "not in the catalogue", order: "Same layers, other order", reversed: "Same layers, the other way round",
      differs: "Differs from the model", severalInModel: "Stands for several build-ups in the model", missingInCatalogue: "Missing in the catalogue", idAndName: "Element ID and build-up name different IDs", twice: "Stands in the catalogue twice", sum: "Layers do not add up to the thickness",
      withoutMeasure: "Layer without a measure", range: "Range instead of a measure", unread: "Measure cannot be read", notFixed: "No fixed measure", withoutLayers: "No layers", partMissing: "Is put together from an ID the catalogue lacks", withoutId: "Build-up without an ID", profile: "Drawn as a profile, layers not comparable", tapered: "Thickness changes along the element, layers not comparable",
      notApproved: "Not approved", notInModel: "Not used in the model", plain: "One material, without an ID", adds: "layers add up to", missing: "missing to the thickness", total: "Total",
    },
  },
  de: {
    catalogue: "Aufbauten", checklist: "Prüfliste", changes: "Änderungen", asOf: "Stand", other: "Weitere", fromModel: "Aus dem Modell", toReview: "Zu prüfen",
    code: "Code", thickness: "Stärke (cm)", name: "Bezeichnung", status: "Status", notes: "Anmerkungen", inModel: "Im Modell", area: "Fläche (m²)",
    number: "Nr.", finding: "Befund", inCatalogue: "Katalog", model: "Modell", on: "Datum", before: "Vorher", after: "Nachher", added: "Aus dem Modell aufgenommen", changed: "Schichten aus dem Modell übernommen",
    kinds: { Wall: ["Wand", "Wände"], Slab: ["Decke", "Decken"], Roof: ["Dach", "Dächer"], Shell: ["Schale", "Schalen"] },
    groups: { Wall: "Wände", Slab: "Decken", Roof: "Dächer", Shell: "Dächer" },
    say: {
      layerMissing: "fehlt im Modell", layerExtra: "fehlt im Katalog", order: "Gleiche Schichten, andere Reihenfolge", reversed: "Gleiche Schichten, umgekehrte Richtung",
      differs: "Weicht vom Modell ab", severalInModel: "Steht im Modell für mehrere Aufbauten", missingInCatalogue: "Fehlt im Katalog", idAndName: "Element-ID und Aufbau nennen verschiedene Codes", twice: "Steht doppelt im Katalog", sum: "Schichten ergeben nicht die Stärke",
      withoutMeasure: "Schicht ohne Maß", range: "Spanne statt Maß", unread: "Maß nicht lesbar", notFixed: "Kein festes Maß", withoutLayers: "Ohne Schichten", partMissing: "Zusammengesetzt aus einem Code, der im Katalog fehlt", withoutId: "Aufbau ohne Code", profile: "Als Profil gezeichnet, Schichten nicht vergleichbar", tapered: "Stärke ändert sich im Verlauf, Schichten nicht vergleichbar",
      notApproved: "Nicht freigegeben", notInModel: "Im Modell nicht verwendet", plain: "Ein Material, ohne Code", adds: "Schichten ergeben", missing: "fehlen auf die Stärke", total: "Gesamt",
    },
  },
};

/** One finding as the lines of the checklist: { finding, code, catalogue, model }. */
export function lineOf(one, words, language) {
  const { say, kinds } = words;
  const size = (value) => (typeof value === "number" ? `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value)} cm` : value ?? null);
  const amount = ({ types, count }) => (types ? list(Object.entries(types).map(([type, number]) => `${number} ${kinds[type][number === 1 ? 0 : 1]}`)) : count);
  const sides = {
    differs: () => {
      const rows = [...(one.total ? [[say.total, size(one.total.catalogue), size(one.total.model)]] : []), ...one.layers.map(({ what, layer, modelLayer, catalogue, model }) => {
        if (modelLayer !== undefined) return [null, list([layer, size(catalogue)]), list([modelLayer || "?", size(model)])];
        return layer ? [`${layer}${what === "thickness" ? "" : ` ${say[what]}`}`, what === "layerMissing" ? size(catalogue) ?? "–" : size(catalogue), size(model)] : [say[what], catalogue, model];
      })];
      const side = (at) => rows.flatMap((row) => (row[at] ? [`${row[0] ? `${row[0]}: ` : ""}${row[at]}`] : [])).join("; ");
      return [side(1), side(2)];
    },
    severalInModel: () => [null, one.structures.map(({ name, cm, count }) => `${list([name, size(cm)])} (${count})`).join("; ")],
    missingInCatalogue: () => [null, `${amount(one)}: ${list(one.structures)}`],
    idAndName: () => [null, `${one.id} / ${one.name} (${one.guids.length})`],
    sum: () => [`${say.total} ${size(one.catalogue)}, ${say.adds} ${size(one.layers)}`, null],
    withoutMeasure: () => [list([one.layer, one.toTheTotal === undefined ? null : `${size(one.toTheTotal)} ${say.missing}`]), size(one.model)],
    partMissing: () => [one.part, null],
    notApproved: () => [list(one.codes.map(({ code, status }) => (status ? `${code} (${status})` : code))), null],
    notInModel: () => [one.usedIn ? list(one.usedIn) : null, one.structure ?? null],
    withoutId: () => [one.looksLike ? `= ${list(one.looksLike)}?` : null, `${list([one.structure, size(one.cm)])} (${amount(one)})`],
    profile: () => [null, `${one.structure} (${one.count})`],
  };
  for (const name of ["range", "unread", "notFixed"]) sides[name] = () => [list([one.layer, one.catalogue]), size(one.model)];
  [sides.plain, sides.tapered] = [sides.withoutId, sides.profile];
  const [catalogue, model] = sides[one.what]?.() ?? [null, null];
  return { finding: say[one.what], code: one.code ?? null, catalogue: catalogue || null, model: model || null };
}

export default async function () {
  return lineOf({ what: "sum", code: "AW01", catalogue: 40, layers: 38.5 }, WORDS.en, "en");
}
$f_d5a2b1b8$, 'UTF8'), 6541, 'd5a2b1b82a0aef1ff6a769707c366cbf3f25a309be080fa138e3e95301f49a35', true),
  ('scripts/workbook.js', convert_to($f_d21dc534$import { writeFile } from "node:fs/promises";
import { excelDesign, excelFile, logo, place, title as sheetTitle } from "/workspace/skills/xlsx/scripts/room-schedule.js";
import { codeAt, natural, sameMaterial } from "/workspace/skills/build-up-catalogue/scripts/codes.js";
import { tidy } from "/workspace/skills/build-up-catalogue/scripts/catalogue.js";
import { cm, layersApart } from "/workspace/skills/build-up-catalogue/scripts/compare.js";
import { lineOf, WORDS } from "/workspace/skills/build-up-catalogue/scripts/words.js";

const [SIZE, AMOUNT, WHOLE, DAY] = ["#,##0.0#", "#,##0.00", "0", "dd.mm.yyyy"];
const UNIT = /(mm|cm|m)\s*$/i;

/** The entries with the build-ups of `take` as the model has them, and a line of history for each. An approved entry that changes is to review again. */
export function takenOver({ catalogue: { entries }, model, coded, materials = {} }, take, words, language, on) {
  const now = [...entries];
  const history = [];
  for (const asked of take) {
    const { code: given, structure: name } = typeof asked === "string" ? { code: asked } : asked;
    const code = codeAt(given);
    if (!code) throw new Error(`take: "${given}" is no ID, such as AW01.`);
    const structures = name ? [...new Map(model.elements.map(({ structure }) => [structure.key, structure])).values(), ...model.composites].filter((one) => one.name === name) : coded.used.find(({ key }) => key === code.key)?.structures.map(({ structure }) => structure) ?? [];
    const kinds = new Set(structures.map(({ layers, name: own }) => `${own} ${JSON.stringify(layers?.map((one) => [one.name, one.value]))}`));
    if (!structures.length) throw new Error(`take: no element of the model is made of ${name ?? given}.`);
    if (kinds.size > 1) throw new Error(`take: ${given} stands for ${kinds.size} build-ups in the model (${structures.map((one) => one.name).join(", ")}). Name the right one: { code: "${given}", structure: "…" }.`);
    const [structure] = structures;
    if (!structure.layers) throw new Error(`take: ${structure.name} is ${structure.kind === "profile" ? "a profile" : "not equally thick"}, so it has no layers to list.`);

    const at = now.findIndex(({ key }) => key === code.key);
    if (at < 0) {
      const own = codeAt(structure.name);
      const near = now.findLast(({ prefix }) => prefix === code.prefix);
      const type = model.elements.find((one) => one.structure.key === structure.key || one.structure.name === structure.name)?.type;
      const layers = structure.layers.map((one) => ({ name: one.name, value: one.value, more: {} }));
      const entry = { key: code.key, prefix: code.prefix, code: code.code, name: own ? own.rest : structure.name, group: near?.group ?? words.groups[type] ?? null, status: words.toReview, notes: null, more: {}, layers, total: { value: structure.total }, sum: structure.total };
      now.splice(near ? now.lastIndexOf(near) + 1 : now.length, 0, entry);
      history.push({ on, code: entry.code, what: words.added, before: null, after: `${layers.map((one) => `${one.name} ${cm(one.value)}`).join(", ")} (cm)` });
      continue;
    }
    const entry = now[at];
    if (entry.parts) throw new Error(`take: ${entry.code} is put together from ${entry.parts.map((one) => one.code).join(", ")}. Take those.`);
    const { pairs, differs } = layersApart(entry, structure.layers, materials);
    const apart = Math.abs((entry.total.value ?? structure.total) - structure.total) > 0.0005;
    if (!differs.length && !apart && entry.layers.every(({ value }) => value !== null)) continue;
    const line = lineOf({ what: "differs", code: entry.code, layers: differs, ...(apart ? { total: { catalogue: cm(entry.total.value), model: cm(structure.total) } } : {}) }, words, language);
    const rows = pairs.flatMap(({ layer, skin }) => {
      const beside = layer ? following(entry.layers, layer) : [];
      if (!skin) return layer.value === null ? [layer, ...beside] : beside;
      const same = layer && sameMaterial(layer.name, skin.name, materials);
      return [{ name: same ? layer.name : skin.name, value: skin.value, more: same ? layer.more : {} }, ...beside];
    });
    now[at] = { ...entry, layers: rows, total: { value: structure.total }, sum: rows.every(({ value, within }) => within || value !== null) ? structure.total : null, status: words.toReview };
    history.push({ on, code: entry.code, what: words.changed, before: [line.catalogue, entry.status].filter(Boolean).join("; "), after: line.model ?? `${cm(structure.total)} cm` });
  }
  return { entries: now, history };
}

const following = (layers, layer) => { const rest = layers.slice(layers.indexOf(layer) + 1); const end = rest.findIndex(({ within }) => !within); return end < 0 ? rest : rest.slice(0, end); };

export async function writeWorkbook({ file, project, entries, unit, coded, findings, history, audience, words, language, on }) {
  const design = await excelDesign();
  const { workbook } = design;
  const inside = audience !== "consultants";
  const head = { design, workbook, note: `${project} · ${words.asOf} ${new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" }).format(day(on))}` };
  const used = new Map(coded.used.map((one) => [one.key, one]));
  const extras = [...new Set(entries.flatMap(({ more, layers, written }) => [more, ...(written ?? layers).map((one) => one.more ?? {})].flatMap((one) => Object.keys(one))))];
  const columns = [
    { title: words.code, width: 12 }, { title: words.thickness, width: 14, numFmt: SIZE }, { title: words.name, width: 44 }, { title: words.status, width: 18 }, ...(inside ? [{ title: words.notes, width: 36 }] : []),
    ...extras.map((title) => ({ title, width: 18 })), { title: words.inModel, width: 14, numFmt: WHOLE }, { title: words.area, width: 14, numFmt: AMOUNT },
  ];
  const groups = [...new Set(entries.map(({ group }) => group ?? null))];
  const rows = groups.flatMap((group) => [
    ...(groups.length > 1 || group ? [{ band: true, cells: [group ?? words.other] }] : []),
    ...entries.filter((entry) => (entry.group ?? null) === group).sort((a, b) => natural(a.code, b.code)).flatMap((entry) => {
      const layers = entry.written ?? entry.layers;
      const amount = used.get(entry.key);
      const sums = !entry.parts && layers.length > 0 && entry.sum !== null && entry.sum === (entry.total.value ?? entry.sum) && !layers.some(({ within, loose }) => within || loose);
      return [
        { entry: true, sums: sums ? layers.length : 0, cells: [entry.code, sums ? cm(entry.sum) : shown(entry.total, unit), entry.name || null, entry.status ?? null, ...(inside ? [entry.notes ?? null] : []), ...extras.map((title) => entry.more[title] ?? null), amount?.count ?? 0, amount?.area ?? null] },
        ...layers.map((layer) => ({ cells: [null, shown(layer, unit), layer.name, null, ...(inside ? [null] : []), ...extras.map((title) => layer.more?.[title] ?? null), null, null] })),
      ];
    }),
  ]);
  sheetOf(head, words.catalogue, columns, rows);
  if (inside) {
    const lines = findings.map((one, index) => { const { finding, code, catalogue, model } = lineOf(one, words, language); return { cells: [index + 1, code, finding, catalogue, model] }; });
    sheetOf(head, words.checklist, [{ title: words.number, width: 6, numFmt: WHOLE }, { title: words.code, width: 12 }, { title: words.finding, width: 40 }, { title: words.inCatalogue, width: 50 }, { title: words.model, width: 50 }], lines);
    if (history.length) sheetOf(head, words.changes, [{ title: words.on, width: 13, numFmt: DAY }, { title: words.code, width: 12 }, { title: words.finding, width: 34 }, { title: words.before, width: 50 }, { title: words.after, width: 50 }], history.map(({ on: date, code, what, before, after }) => ({ cells: [day(date), code, what, before, after] })));
  }
  await writeFile(file, await excelFile(workbook, design.language));
}

const day = (on) => (/^\d{4}-\d\d-\d\d$/.test(on) ? new Date(`${on}T00:00:00Z`) : on);
const shown = ({ value, text, range, loose }, unit) => {
  if (text && (value === null || loose)) return (range || loose) && !UNIT.test(text) && unit !== "cm" ? `${text} ${unit}` : text;
  return value === null ? null : tidy(cm(value));
};

function sheetOf({ design: { styles, language }, workbook, note }, title, columns, rows) {
  const sheet = workbook.addWorksheet(title, { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  columns.forEach(({ width }, index) => { sheet.getColumn(index + 1).width = width; });
  const top = language?.logo?.edge === "top" ? logo(sheet, workbook, language, 1, columns.length) : 0;
  sheetTitle(sheet, styles, top + 1, title, columns.length);
  sheet.getCell(top + 2, 1).value = note;
  place(sheet.getCell(top + 2, 1), styles.note);
  const head = top + 4;
  columns.forEach(({ title: text, numFmt }, index) => {
    const cell = sheet.getCell(head, index + 1);
    cell.value = text;
    place(cell, { ...styles.header, alignment: { ...styles.header.alignment, wrapText: true, ...(numFmt ? { horizontal: "right" } : {}) } });
  });
  rows.forEach(({ band, entry, sums, cells }, index) => {
    const at = head + 1 + index;
    columns.forEach(({ numFmt }, column) => {
      const [cell, value] = [sheet.getCell(at, column + 1), cells[column] ?? null];
      const isNumber = typeof value === "number";
      const style = band ? { ...styles.total, alignment: { ...styles.total.alignment, horizontal: "left" } } : isNumber || (numFmt && value !== null) ? styles.number : { ...styles.cell, alignment: { ...styles.cell.alignment, wrapText: true, vertical: "top" } };
      place(cell, entry ? { ...style, font: { ...style.font, bold: true } } : style, isNumber || value instanceof Date ? numFmt : undefined);
      cell.value = sums && column === 1 ? { formula: `SUM(B${at + 1}:B${at + sums})`, result: value } : value;
    });
  });
  sheet.views = [{ showGridLines: false, state: "frozen", ySplit: head }];
  sheet.pageSetup.printTitlesRow = `${head}:${head}`;
  if (language?.logo?.edge === "bottom") sheet.headerFooter.oddFooter = "&R&P / &N";
}

export default async function () {
  return { days: day("2026-01-02").toISOString(), words: Object.keys(WORDS) };
}
$f_d21dc534$, 'UTF8'), 10265, 'd21dc534a245866a9ed6afb54ce589748c66172d4e903bea5b0ae0eeb0a601fb', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'build-up-catalogue'
  AND "platform_skills"."revision" = '52d2d68fa9724b0cf0fc2b9e6943c1462ad6b2a5dd7e832146e3ce89d932ee0e'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'build-up-catalogue' AND "created_by" = 'migration' AND "revision" = '52d2d68fa9724b0cf0fc2b9e6943c1462ad6b2a5dd7e832146e3ce89d932ee0e'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

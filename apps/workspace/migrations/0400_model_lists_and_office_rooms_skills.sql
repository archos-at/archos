-- 0400: two platform skills for the model open in Archicad. `model-lists` counts it
-- and keeps its door, window and room lists as one workbook that is refreshed with
-- what people added; `office-rooms` draws a room from the office's favorites.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- model-lists: 6 files, revision f201d3a25f20e7a7029cc421209b6b8aabf6e29c7b7f9ea4e4c3612c4ee06610
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'model-lists',
  $s_d648f54e$Counting everything in the model open in Archicad, or a door, window or room list as Excel? And whether a list made earlier is still up to date.$s_d648f54e$,
  $s_b61e9ccb$# Counts and lists from the open model

An office keeps lists of its doors, windows and rooms beside the model, types into them what the model does not know, and cannot tell a week later whether they still hold. Here one run reads the model, writes the workbook, and later refreshes it with everything people added.

[`scripts/model-lists.js`](scripts/model-lists.js) does all of it; its head says every option.

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { modelLists } from "/workspace/skills/model-lists/scripts/model-lists.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => modelLists({ read, project: "<project name>", language: "de", file: "/workspace/<name>.xlsx" })
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`.

## Which run

- **Count everything, or a new list**: `file` alone. The first sheet counts every kind of element by name and size, for each story; `lists` says which lists stand beside it.
- **Is this list still right?** `before` with the path of their workbook under `/workspace/in/`, without `file`. Nothing is written; `upToDate` and `changes` say what was added, removed or changed, with the GUIDs to light up in the model.
- **Bring it up to date**: `before` and `file`. Columns, notes, colours and formulas of theirs move along with their element, their own sheets stay. What left the model stands on a sheet of its own with the notes it had.
- In the columns from the model, the model wins. A number typed there by hand is gone after the refresh: `changes` names it, so say it before you write.

## The office's own columns

Take them from a list or a skill of the office when there is one, in its order and its words. `columns: { doors: ["id", "room", { title: "Fire rating", property: "<key>" }, { title: "Stamp" }] }`: a field of the script, a property by the key from cad-read `view: properties`, or a title alone for people to fill in. A property that is empty on every door is no source: say so, and offer to set it in the model, where the list then finds it.

## What to say

The totals, then only what is wrong: `findings` holds numbers given twice, elements without a number, openings without a room beside them and openings lying on each other, which count twice. `unreadable` were counted but stand in no list. A curved or polygonal wall leaves the room of its openings empty. The count covers the whole floor plan, elements on hidden layers too.

A refusal of the script names what the person has to change in their workbook. Pass it on; do not work around it by writing over the file.$s_b61e9ccb$,
  $s_540b8a2b${"title":"Counts and lists from the open model"}$s_540b8a2b$::jsonb,
  true, 'always', 'f201d3a25f20e7a7029cc421209b6b8aabf6e29c7b7f9ea4e4c3612c4ee06610', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_8b9c58b2$---
name: model-lists
description: Counting everything in the model open in Archicad, or a door, window or room list as Excel? And whether a list made earlier is still up to date.
metadata:
  title: Counts and lists from the open model
---

# Counts and lists from the open model

An office keeps lists of its doors, windows and rooms beside the model, types into them what the model does not know, and cannot tell a week later whether they still hold. Here one run reads the model, writes the workbook, and later refreshes it with everything people added.

[`scripts/model-lists.js`](scripts/model-lists.js) does all of it; its head says every option.

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { modelLists } from "/workspace/skills/model-lists/scripts/model-lists.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => modelLists({ read, project: "<project name>", language: "de", file: "/workspace/<name>.xlsx" })
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`.

## Which run

- **Count everything, or a new list**: `file` alone. The first sheet counts every kind of element by name and size, for each story; `lists` says which lists stand beside it.
- **Is this list still right?** `before` with the path of their workbook under `/workspace/in/`, without `file`. Nothing is written; `upToDate` and `changes` say what was added, removed or changed, with the GUIDs to light up in the model.
- **Bring it up to date**: `before` and `file`. Columns, notes, colours and formulas of theirs move along with their element, their own sheets stay. What left the model stands on a sheet of its own with the notes it had.
- In the columns from the model, the model wins. A number typed there by hand is gone after the refresh: `changes` names it, so say it before you write.

## The office's own columns

Take them from a list or a skill of the office when there is one, in its order and its words. `columns: { doors: ["id", "room", { title: "Fire rating", property: "<key>" }, { title: "Stamp" }] }`: a field of the script, a property by the key from cad-read `view: properties`, or a title alone for people to fill in. A property that is empty on every door is no source: say so, and offer to set it in the model, where the list then finds it.

## What to say

The totals, then only what is wrong: `findings` holds numbers given twice, elements without a number, openings without a room beside them and openings lying on each other, which count twice. `unreadable` were counted but stand in no list. A curved or polygonal wall leaves the room of its openings empty. The count covers the whole floor plan, elements on hidden layers too.

A refusal of the script names what the person has to change in their workbook. Pass it on; do not work around it by writing over the file.
$f_8b9c58b2$, 'UTF8'), 2955, '8b9c58b295addc4b518b420100ad799cbb65934b070ec37b6631d95a418966f5', true),
  ('scripts/kept-sheets.js', convert_to($f_ec08a2a1$import ExcelJS from "exceljs";
import JSZip from "jszip";

const MARK = "model-lists:";
const LOST_ON_SAVING = /^xl\/(charts|pivotTables|ctrlProps|slicers|diagrams)\//;

export const markOf = (field) => MARK + field;
const isBlank = (value) => value === null || value === undefined || value === "";
export const plain = (value) => (value?.richText ? value.richText.map(({ text }) => text).join("") : value?.formula || value?.sharedFormula ? value.result ?? null : value ?? null);
const letters = (column) => (column > 26 ? letters(Math.floor((column - 1) / 26)) : "") + String.fromCharCode(65 + ((column - 1) % 26));
const numberOf = (name) => [...name].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

/** An earlier workbook with the sheets these scripts wrote, by table id. Everything a person added is told apart by a hidden row of marks. */
export async function openEarlier(bytes) {
  const lost = Object.keys((await JSZip.loadAsync(bytes)).files).find((name) => LOST_ON_SAVING.test(name));
  if (lost) throw new Error(`The workbook holds a ${lost.split("/")[1].replace(/s$/, "")}, which would be lost on saving. Ask the person to move it into a workbook of its own, or write a new file.`);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const tables = new Map();
  for (const sheet of workbook.worksheets) {
    const table = readTable(sheet);
    if (table) tables.set(table.id, table);
  }
  if (!tables.size) throw new Error("No sheet of this workbook came from here, so there is nothing to refresh. Compare it line by line instead, and write a new file.");
  return { workbook, tables };
}

function readTable(sheet) {
  for (let number = 1; number <= Math.min(sheet.rowCount, 12); number += 1) {
    const marks = new Map();
    sheet.getRow(number).eachCell((cell, column) => {
      if (String(cell.value).startsWith(MARK)) marks.set(column, String(cell.value).slice(MARK.length));
    });
    const key = [...marks].find(([, field]) => field.startsWith("key:"));
    if (key) return tableAt(sheet, number + 1, marks, key);
  }
  return null;
}

function tableAt(sheet, head, marks, [keyColumn, keyMark]) {
  const columns = [];
  sheet.getRow(head).eachCell((cell, column) => {
    if (column !== keyColumn) columns.push({ column, title: String(plain(cell.value)), field: marks.get(column) ?? null });
  });
  const own = columns.filter(({ field }) => !field);
  const twice = own.find(({ title }, index) => own.findIndex((one) => one.title === title) !== index);
  if (twice) throw new Error(`Sheet "${sheet.name}" has two columns titled "${twice.title}". Ask the person to rename one.`);
  const rows = new Map();
  for (let number = head + 1; number <= sheet.rowCount; number += 1) {
    const row = sheet.getRow(number);
    const key = plain(row.getCell(keyColumn).value);
    if (!key) {
      let filled = false;
      row.eachCell((cell) => { filled ||= !isBlank(cell.value); });
      if (filled) throw new Error(`Sheet "${sheet.name}", row ${number} was added by hand and belongs to no element, so it would be lost. Ask the person to move it to a sheet of their own.`);
    } else if (rows.has(key)) throw new Error(`Sheet "${sheet.name}" holds the same element in rows ${rows.get(key).number} and ${number}. Ask the person to delete the copy.`);
    else rows.set(key, { number, cells: new Map(columns.map(({ column, title, field }) => [field ?? `own:${title}`, row.getCell(column)])) });
  }
  return { id: keyMark.slice("key:".length), sheet, position: sheet.orderNo, columns, own, rows };
}

export const isFilled = (cell) => Boolean(cell) && !isBlank(cell.value);

/** Puts a person's cell into its new place: value, look, comment and choices, and a formula that follows its rows and columns. */
export function keep(from, to, moved) {
  if (!from) return;
  to.style = structuredClone(from.style);
  if (from.note) to.note = from.note;
  if (from.dataValidation) to.dataValidation = from.dataValidation;
  to.value = from.formula ? { formula: follow(from.formula, moved), result: from.result } : from.value;
}

const REFERENCE = /(?<![\w.!$'])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(.!])|(?<![\w.!$'])(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![\w(.!])/g;

function follow(formula, { row, column }) {
  const name = (text) => letters(column.get(numberOf(text)) ?? numberOf(text));
  return formula.split(/("(?:[^"]|"")*")/).map((part, index) => index % 2 ? part : part.replace(REFERENCE, (_, a, from, b, number, c, first, d, last) =>
    from ? `${a}${name(from)}${b}${row.get(Number(number)) ?? number}` : `${c}${name(first)}:${d}${name(last)}`)).join("");
}

export { letters };

export default async function () {
  const moved = { row: new Map([[5, 9]]), column: new Map([[4, 5]]) };
  return follow('IF(D5>2,$D$5*A1,"D5")&SUM(D:D)&Rooms!D5', moved);
}
$f_ec08a2a1$, 'UTF8'), 4828, 'ec08a2a13812aa36534b852363ae2f5f741261c510b05888d7cc9f1cddb4d7f3', true),
  ('scripts/model-lists.js', convert_to($f_d149892f$import { readFile, writeFile } from "node:fs/promises";
import { excelDesign, excelFile, logo, place, title as sheetTitle } from "/workspace/skills/xlsx/scripts/room-schedule.js";
import { isFilled, keep, letters, markOf, openEarlier, plain } from "/workspace/skills/model-lists/scripts/kept-sheets.js";
import { natural, readModel } from "/workspace/skills/model-lists/scripts/read-model.js";
import { sampleModel } from "/workspace/skills/model-lists/scripts/sample-model.js";
import { WORDS } from "/workspace/skills/model-lists/scripts/words.js";

const TYPES = { doors: "Door", windows: "Window", rooms: "Zone" };
const COLUMNS = {
  doors: ["id", "room", "roomOpposite", "width", "height", "wall", "wallThickness"],
  windows: ["id", "room", "width", "height", "sillHeight", "area", "wall"],
  rooms: ["number", "name", "area", "perimeter", "height", "doors", "windows", "windowArea"],
};
const FIELDS = { doors: ["id", "room", "roomOpposite", "width", "height", "sillHeight", "area", "wall", "wallThickness"], rooms: ["id", ...COLUMNS.rooms] };
FIELDS.windows = FIELDS.doors;
const SUMMED = ["area", "windowArea", "doors", "windows"];
const [AMOUNT, WHOLE, FINE] = ["#,##0.00", "0", "0.000"];
const LISTED = 40;

const rounded = (value) => (typeof value === "number" ? Math.round(value * 1000) / 1000 : Array.isArray(value) ? value.join(", ") : value === "" ? null : value ?? null);

/**
 * Counts the open model and lists its doors, windows and rooms in one workbook.
 * read       answers cad-read for the project: (input) => result
 * project    the name in the head of the sheets
 * file       where the workbook goes; without it nothing is written and the answer only says what changed
 * before     the path of the workbook to refresh or to check
 * lists      which of "doors", "windows", "rooms" stand beside the count
 * columns    by list: a field, or { title, field }, { title, property } with a property key, or { title } alone for people to fill in
 * language   "en" or "de"; `words` replaces single words
 */
export async function modelLists({ read, project, file, before, lists = ["doors", "windows", "rooms"], columns = {}, language = "en", words = {} }) {
  const said = { ...WORDS[language], ...words, kinds: { ...WORDS[language].kinds, ...words.kinds } };
  const chosen = Object.fromEntries(lists.map((name) => [name, (columns[name] ?? COLUMNS[name]).map((one) => columnOf(name, one, said))]));
  const properties = Object.fromEntries(lists.map((name) => [TYPES[name], chosen[name].flatMap(({ property }) => property ?? [])]));
  const model = await readModel(read, { properties });
  const earlier = before ? await openEarlier(await readFile(before)) : null;
  const tables = [countTable(model, said, language), ...lists.map((name) => listTable(name, model, chosen[name], said))];
  refuseAnotherModel(tables, earlier);

  const changes = Object.fromEntries(tables.flatMap((table) => (earlier?.tables.has(table.id) ? [[table.id, compared(table, earlier.tables.get(table.id))]] : [])));
  if (file) await write({ file, project, tables, earlier, said, language });
  const kinds = new Map();
  for (const { kind, total } of model.groups) kinds.set(said.kinds[kind], (kinds.get(said.kinds[kind]) ?? 0) + total);
  return {
    ...(file ? { file } : {}),
    totals: Object.fromEntries(kinds),
    ...(earlier ? { upToDate: Object.values(changes).every((one) => !one.added.count && !one.removed.count && !one.changed.count), changes } : {}),
    findings: Object.fromEntries(lists.map((name) => [name, model.findings[name]])),
    unreadable: model.unreadable,
  };
}

function columnOf(list, asked, said) {
  const one = typeof asked === "string" ? { field: asked } : asked;
  if (one.property) return { title: one.title ?? one.property, property: one.property, field: `property:${one.property}` };
  if (!one.field) return { title: one.title, own: true };
  if (!FIELDS[list].includes(one.field)) throw new Error(`${list} have no field "${one.field}". They have: ${FIELDS[list].join(", ")}. Anything else is a { title, property }.`);
  const numFmt = one.field === "wallThickness" ? FINE : ["doors", "windows"].includes(one.field) ? WHOLE : AMOUNT;
  const word = { doors: said.kinds.Door, windows: said.kinds.Window }[one.field] ?? said[one.field];
  return { title: one.title ?? word, field: one.field, numFmt, sum: SUMMED.includes(one.field) };
}

function countTable({ groups, stories }, said, language) {
  const used = [...new Set(groups.flatMap((group) => [...group.stories.keys()]))].sort((a, b) => a - b);
  const number = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  const sizeOf = ({ size, round }) => (size.length ? `${round ? "Ø " : ""}${(round ? size.slice(0, 1) : size).map((one) => number.format(one)).join(" × ")} m` : null);
  const columns = [
    { title: said.element, field: "element" }, { title: said.size, field: "size" }, { title: said.count, field: "count", numFmt: WHOLE, sum: true },
    ...used.map((story) => ({ title: stories.get(story) ?? "–", field: `story:${story}`, numFmt: WHOLE, sum: true })),
    ...["length", "area", "volume"].map((field) => ({ title: said[field], field, numFmt: AMOUNT, sum: true })),
    { title: said.notes, own: true },
  ];
  const sections = Object.keys(said.kinds).map((kind) => ({
    key: kind, title: said.kinds[kind],
    rows: groups.filter((group) => group.kind === kind).map((group) => ({
      key: group.key,
      label: [said.kinds[kind], group.name, sizeOf(group)].filter(Boolean).join(" "),
      values: { element: group.name || said.unnamed, size: sizeOf(group), count: group.total, length: group.length, area: group.area, volume: group.volume, ...Object.fromEntries(used.map((story) => [`story:${story}`, group.stories.get(story) ?? null])) },
    })),
  }));
  return { id: "counts", title: said.counts, columns, sections: sections.filter(({ rows }) => rows.length) };
}

function listTable(name, { lists, stories }, columns, said) {
  const labelOf = ({ values }) => (name === "rooms" ? [values.number, values.name].filter(Boolean).join(" ") : values.id) || "?";
  const rows = [...lists[name]].sort((a, b) => a.story - b.story || natural(a.values.number ?? a.values.id, b.values.number ?? b.values.id) || natural(a.values.room, b.values.room) || natural(a.guid, b.guid));
  const sections = [...new Set(rows.map(({ story }) => story))].map((story) => {
    const members = rows.filter((row) => row.story === story);
    return {
      key: `story ${story}`, title: `${stories.get(story) ?? "–"} (${members.length})`,
      rows: members.map((row) => ({ key: row.guid, label: labelOf(row), values: Object.fromEntries(columns.filter(({ own }) => !own).map(({ field, property }) => [field, property ? row.properties[property] : row.values[field]])) })),
    };
  });
  const all = [...columns, ...(columns.some(({ own }) => own) ? [] : [{ title: said.notes, own: true }])];
  return { id: name, title: said[name], columns: all, sections, total: `${said.total} (${rows.length})` };
}

const rowsOf = (table) => table.sections.flatMap(({ rows }) => rows);
const isElement = (key) => !key.startsWith("band:");

function refuseAnotherModel(tables, earlier) {
  const known = tables.filter(({ id }) => id !== "counts" && earlier?.tables.has(id)).map((table) => {
    const keys = [...earlier.tables.get(table.id).rows.keys()].filter(isElement);
    return { before: keys.length, still: rowsOf(table).filter(({ key }) => keys.includes(key)).length };
  });
  if (known.some(({ before }) => before) && known.every(({ still }) => !still)) throw new Error("None of the elements in this workbook is in the open model: it belongs to another project. Ask which model the person means.");
}

const some = (all) => ({ count: all.length, first: all.slice(0, LISTED) });

function compared(table, old) {
  const rows = rowsOf(table);
  const now = new Set(rows.map(({ key }) => key));
  const named = ({ key, label }) => (table.id === "counts" ? { label } : { label, guid: key });
  const fields = table.columns.filter(({ field }) => field && old.columns.some((one) => one.field === field));
  const changed = rows.filter(({ key }) => old.rows.has(key)).flatMap((row) => {
    const cells = old.rows.get(row.key).cells;
    const differs = fields.flatMap(({ field, title }) => {
      const [was, is] = [rounded(plain(cells.get(field).value)), rounded(row.values[field])];
      return was === is ? [] : [{ column: title, was, is }];
    });
    return differs.length ? [{ ...named(row), differs }] : [];
  });
  return {
    added: some(rows.filter(({ key }) => !old.rows.has(key)).map((row) => ({ ...named(row), ...(table.id === "counts" ? { count: row.values.count } : {}) }))),
    removed: some(removedFrom(old, now).map(({ label }) => ({ label }))),
    changed: some(changed),
  };
}

function removedFrom(old, now) {
  return [...old.rows].filter(([key]) => isElement(key) && !now.has(key)).map(([key, { cells }]) => {
    const texts = [...cells].filter(([field]) => ["id", "number", "name", "element", "size"].includes(field)).map(([, cell]) => plain(cell.value));
    const notes = old.own.filter(({ title }) => isFilled(cells.get(`own:${title}`))).map(({ title }) => `${title}: ${plain(cells.get(`own:${title}`).value)}`);
    return { key, label: texts.filter(Boolean).join(" ") || "?", notes: notes.join("; ") || null };
  });
}

async function write({ file, project, tables, earlier, said, language }) {
  const design = await excelDesign();
  const workbook = earlier?.workbook ?? design.workbook;
  const day = new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date());
  const removed = tables.flatMap((table) => {
    const old = earlier?.tables.get(table.id);
    const now = new Set(rowsOf(table).map(({ key }) => key));
    return old ? removedFrom(old, now).filter(({ notes }) => table.id !== "counts" || notes).map((one) => ({ key: `${table.id} ${one.key} ${day}`, values: { list: table.title, id: one.label, notes: one.notes, removedOn: day } })) : [];
  });
  const gone = earlier?.tables.get("gone");
  const before = gone ? [...gone.rows].map(([key, { cells }]) => ({ key, values: Object.fromEntries([...cells].map(([field, cell]) => [field, plain(cell.value)])) })) : [];
  const all = [...before, ...removed.filter(({ key }) => !before.some((one) => one.key === key))];
  const goneTable = { id: "gone", title: said.gone, columns: ["list", "id", "notes", "removedOn"].map((field) => ({ field, title: said[field] })), sections: [{ rows: all }] };
  const head = { note: `${project} · ${said.asOf} ${day}`, ...design };
  for (const table of all.length ? [...tables, goneTable] : tables) writeTable(workbook, table, earlier?.tables.get(table.id), head);
  await writeFile(file, await excelFile(workbook, design.language));
}

function writeTable(workbook, table, old, { styles, language, note }) {
  const own = (old?.own ?? []).filter(({ title }) => !table.columns.some((one) => one.own && one.title === title));
  const columns = [...table.columns, ...own.map(({ title }) => ({ title, own: true }))];
  const name = old?.sheet.name ?? table.title;
  if (old) workbook.removeWorksheet(old.sheet.id);
  else if (workbook.getWorksheet(name)) throw new Error(`The workbook already has a sheet "${name}" that is not from here. Ask the person to rename it.`);
  const sheet = workbook.addWorksheet(name, { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  if (old) sheet.orderNo = old.position;
  const keyColumn = columns.length + 1;
  const lines = table.sections.flatMap(({ key, title, rows }) => [...(title ? [{ band: key, title, count: rows.length }] : []), ...rows]);
  if (table.total && table.sections.length > 1) lines.push({ band: "total", title: table.total, count: null });
  columns.forEach((column, index) => {
    const longest = Math.max(column.title.length * 0.7, ...lines.map((line) => (line.values ? String(rounded(line.values[column.field]) ?? "").length : index ? 0 : line.title.length)));
    sheet.getColumn(index + 1).width = old && column.own ? widthOf(old, column.title) : Math.min(46, Math.max(column.own ? 24 : 10, longest + 3));
  });

  const top = language?.logo?.edge === "top" ? logo(sheet, workbook, language, 1, columns.length) : 0;
  sheetTitle(sheet, styles, top + 1, table.title, columns.length);
  sheet.getCell(top + 2, 1).value = note;
  place(sheet.getCell(top + 2, 1), styles.note);
  const head = top + 4;
  columns.forEach(({ title, field, numFmt }, index) => {
    const cell = sheet.getCell(head, index + 1);
    cell.value = title;
    place(cell, { ...styles.header, alignment: { ...styles.header.alignment, wrapText: true, ...(numFmt ? { horizontal: "right" } : {}) } });
    if (field) sheet.getCell(head - 1, index + 1).value = markOf(field);
  });
  sheet.getCell(head - 1, keyColumn).value = markOf(`key:${table.id}`);
  sheet.getCell(head, keyColumn).value = "GUID";
  sheet.getRow(head - 1).hidden = true;
  sheet.getColumn(keyColumn).hidden = true;

  const moved = movedBetween(old, columns, lines, head);
  lines.forEach((line, index) => {
    const row = head + 1 + index;
    sheet.getCell(row, keyColumn).value = line.values ? line.key : `band:${line.band}`;
    if (line.values) columns.forEach((column, at) => writeCell(sheet.getCell(row, at + 1), column, line, old, styles, moved));
    else writeBand(sheet, row, line, columns, lines, head, { old, styles, moved });
  });
  sheet.views = [{ showGridLines: false, state: "frozen", xSplit: 1, ySplit: head }];
  sheet.pageSetup.printTitlesRow = `${head}:${head}`;
  if (language?.logo?.edge === "bottom") sheet.headerFooter.oddFooter = "&R&P / &N";
}

const widthOf = (old, title) => old.sheet.getColumn(old.own.find((one) => one.title === title)?.column ?? 1).width ?? 24;

function movedBetween(old, columns, lines, head) {
  const [row, column] = [new Map(), new Map()];
  for (const one of old?.columns ?? []) {
    const at = columns.findIndex(({ own, field, title }) => (one.field ? field === one.field : own && title === one.title));
    if (at >= 0) column.set(one.column, at + 1);
  }
  lines.forEach((line, index) => {
    const was = old?.rows.get(line.values ? line.key : `band:${line.band}`);
    if (was) row.set(was.number, head + 1 + index);
  });
  return { row, column };
}

function writeCell(cell, { own, title, field, numFmt }, { key, values }, old, styles, moved) {
  const value = own ? null : rounded(values[field]);
  place(cell, typeof value === "number" ? styles.number : styles.cell, typeof value === "number" ? numFmt : undefined);
  if (own) keep(old?.rows.get(key)?.cells.get(`own:${title}`), cell, moved);
  else cell.value = value;
}

function writeBand(sheet, row, { band, title, count }, columns, lines, head, { old, styles, moved }) {
  const [from, to] = band === "total" ? [head + 1, row - 1] : [row + 1, row + count];
  columns.forEach(({ field, numFmt, sum, own, title: column }, index) => {
    const cell = sheet.getCell(row, index + 1);
    place(cell, sum ? styles.total : { ...styles.total, alignment: { ...styles.total.alignment, horizontal: "left" } }, sum ? numFmt : undefined);
    if (own) keep(old?.rows.get(`band:${band}`)?.cells.get(`own:${column}`), cell, moved);
    else if (!index) cell.value = title;
    else if (sum) {
      const values = lines.slice(from - head - 1, to - head).flatMap((line) => line.values?.[field] ?? []);
      if (values.length) cell.value = { formula: `SUBTOTAL(9,${letters(index + 1)}${from}:${letters(index + 1)}${to})`, result: rounded(values.reduce((sum, one) => sum + rounded(one), 0)) };
    }
  });
}

export default async function () {
  const file = "/workspace/Element-lists.xlsx";
  const first = await modelLists({ read: sampleModel(), project: "Sample school", file });
  const again = await modelLists({ read: sampleModel(), project: "Sample school", before: file });
  return { ...first, upToDate: again.upToDate };
}
$f_d149892f$, 'UTF8'), 16012, 'd149892f8710718438f6cda7a1e8a82e7dcc852618044bb44f9d1a96c115f063', true),
  ('scripts/read-model.js', convert_to($f_fa480a55$import { sampleModel } from "/workspace/skills/model-lists/scripts/sample-model.js";

const BATCH = 500;
const FLOOR_PLAN = [{ databaseId: { guid: "d5d16dd4-093f-4674-895d-410d634d8c7e" } }];
export const KINDS = ["Door", "Window", "Skylight", "Opening", "CurtainWall", "Wall", "Slab", "Roof", "Shell", "Column", "Beam", "Stair", "Railing", "Object", "Lamp", "Mesh", "Morph", "Zone"];
const LENGTH = { Wall: "length", Beam: "leftLength" };
const AREA = { Wall: "referenceSideSurface", Slab: "topSurface", Roof: "topSurface", Zone: "netArea" };
const VOLUME = { Wall: ["volume"], Slab: ["volume"], Roof: ["volume"], Shell: ["volume"], Beam: ["volume"], Column: ["coreVolume", "veneerVolume"], Mesh: ["volume"], Morph: ["volume"] };
const MEASURED = KINDS.filter((kind) => LENGTH[kind] || AREA[kind] || VOLUME[kind]);

const ids = (guids) => guids.map((guid) => ({ elementId: { guid } }));
const point = ({ x, y }) => [x, y];
export const natural = (left, right) => String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true, sensitivity: "base" });

/** `read` takes the input of cad-read beside the project id and answers its result. `properties` are office property keys by element type. */
export async function readModel(read, { properties = {} } = {}) {
  const call = async (name, args, list) => {
    const first = await read({ view: "call", name, arguments: args });
    let page = first;
    while (list && page.nextPageToken) {
      page = await read({ view: "call", name, arguments: args, pageToken: page.nextPageToken });
      first.answer[list].push(...page.answer[list]);
    }
    return first.answer;
  };
  const eachOf = async (guids, name, list, more = {}) => {
    const found = new Map();
    for (let start = 0; start < guids.length; start += BATCH) {
      const part = guids.slice(start, start + BATCH);
      const answer = (await call(name, { elements: ids(part), ...more }, list))[list];
      if (answer.length !== part.length) throw new Error(`${name} answered for ${answer.length} of ${part.length} elements: a count from it would be wrong.`);
      part.forEach((guid, index) => found.set(guid, answer[index] ?? {}));
    }
    return found;
  };

  const { stories } = await call("project_get_stories", {});
  const table = [];
  for (let total = 1; table.length < total; ) {
    const page = await call("elements_get_element_table", { columns: [{ field: "ElementType" }], databases: FLOOR_PLAN, filter: { types: KINDS }, offset: table.length, limit: 5000 }, "rows");
    total = page.rows.length ? page.totalRowCount : 0;
    table.push(...page.rows);
  }
  const kindOf = new Map(table);
  const guids = [...kindOf.keys()];
  const described = await eachOf(guids, "elements_get_details_of_elements", "detailsOfElements", { fields: ["type", "id", "floorIndex", "details"] });
  const quantities = await eachOf(guids.filter((guid) => MEASURED.includes(kindOf.get(guid))), "elements_get_quantities_of_elements", "quantitiesOfElements");
  const structures = new Map();
  for (const attributeType of ["Composite", "Profile", "BuildingMaterial"]) {
    for (const one of (await call("attributes_get_attributes_by_type", { attributeType }, "attributes")).attributes) structures.set(one.attributeId.guid.toUpperCase(), one.name);
  }

  const elements = guids.map((guid) => {
    const { id = null, floorIndex = null, details } = described.get(guid);
    return { guid, kind: kindOf.get(guid), id: id || null, story: floorIndex, details: details && !details.error ? details : null, quantities: quantities.get(guid)?.quantities ?? {}, properties: {} };
  });
  const byGuid = new Map(elements.map((one) => [one.guid.toUpperCase(), one]));
  for (const [kind, columns] of Object.entries(properties)) {
    if (!columns.length) continue;
    for (let offset = 0, total = 1; offset < total; offset += BATCH) {
      const page = await read({ view: "elements", types: [kind], columns, limit: BATCH, offset });
      total = page.total;
      for (const row of page.rows) Object.assign(byGuid.get(row.guid.toUpperCase())?.properties ?? {}, row.values);
    }
  }
  return { stories: storyNames(stories), elements, groups: groupsOf(elements, structures), ...listsOf(elements, byGuid) };
}

function storyNames(stories) {
  const shared = new Map();
  for (const { name } of stories) shared.set(name, (shared.get(name) ?? 0) + 1);
  return new Map(stories.map(({ index, name }) => [index, name && shared.get(name) === 1 ? name : `${name ?? ""} ${index}`.trim()]));
}

function groupsOf(elements, structures) {
  const groups = new Map();
  for (const { kind, story, details, quantities } of elements) {
    const [name, size] = [nameOf(kind, details ?? {}, structures), sizeOf(kind, details ?? {})];
    const key = [kind, name, size.map((one) => one.toFixed(3)).join("x")].join("|");
    if (!groups.has(key)) groups.set(key, { key, kind, name, size, round: Boolean(details?.segments?.[0]?.circleBased), total: 0, stories: new Map(), length: null, area: null, volume: null });
    const group = groups.get(key);
    const add = (quantity, value) => { if (Number.isFinite(value)) group[quantity] = (group[quantity] ?? 0) + value; };
    group.total += 1;
    group.stories.set(story, (group.stories.get(story) ?? 0) + 1);
    add("length", quantities[LENGTH[kind]]);
    add("area", (kind === "Door" || kind === "Window") && details ? details.width * details.height : quantities[AREA[kind]]);
    for (const name of VOLUME[kind] ?? []) add("volume", quantities[name]);
  }
  return [...groups.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || natural(a.name, b.name) || natural(a.key, b.key));
}

function nameOf(kind, details, structures) {
  if (kind === "Zone") return details.name ?? "";
  if (details.libPart) return details.libPart.name ?? "";
  const segment = details.segments?.[0] ?? {};
  for (const source of [details, segment.geometry ?? segment]) {
    for (const reference of ["compositeId", "profileId", "buildingMaterialId"]) {
      const name = structures.get(source[reference]?.guid?.toUpperCase());
      if (name) return name;
    }
  }
  return "";
}

function sizeOf(kind, { width, height, depth, thickness, begThickness, endThickness }) {
  const sizes = { Door: [width, height], Window: [width, height], Skylight: [width, height], Wall: begThickness === endThickness ? [begThickness] : [begThickness, endThickness], Slab: [thickness], Roof: [thickness], Shell: [thickness], Column: [width, depth], Beam: [width, height] };
  return (sizes[kind] ?? []).filter((one) => Number.isFinite(one) && one > 0);
}

function listsOf(elements, byGuid) {
  const row = (one, values) => ({ guid: one.guid, story: one.story, values: { id: one.id, ...values }, properties: one.properties });
  const readable = (kind) => elements.filter((one) => one.kind === kind && one.details);
  const rooms = readable("Zone").map((one) => {
    const { numberStr: number, name, height } = one.details;
    const outline = one.details.polygonOutline.map(point);
    const [xs, ys] = [outline.map(([x]) => x), outline.map(([, y]) => y)];
    const values = { number: number || null, name: name || null, height, area: one.quantities.netArea ?? null, perimeter: one.quantities.netPerimeter ?? null, doors: 0, windows: 0, windowArea: 0 };
    return { ...row(one, values), outline, holes: (one.details.holes ?? []).map((hole) => (hole.polygonOutline ?? []).map(point)), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const openings = (kind) => readable(kind).map((one) => {
    const { width, height, sillHeight, centerOffset, ownerElementId } = one.details;
    const wall = byGuid.get(ownerElementId?.guid?.toUpperCase());
    const beside = wall?.details ? roomsBeside(rooms, wall.details, [centerOffset, centerOffset - width / 4, centerOffset + width / 4], one.story) : [];
    for (const room of beside) {
      room.values[kind === "Door" ? "doors" : "windows"] += 1;
      if (kind === "Window") room.values.windowArea += width * height;
    }
    const [room, roomOpposite] = beside.map(({ values }) => [values.number, values.name].filter(Boolean).join(" "));
    const place = [ownerElementId?.guid, centerOffset?.toFixed(3), sillHeight?.toFixed(3)].join("|");
    return { ...row(one, { width, height, sillHeight, area: width * height, room: room ?? null, roomOpposite: roomOpposite ?? null, wall: wall?.id ?? null, wallThickness: wall?.details?.begThickness ?? null }), place };
  });
  const lists = { doors: openings("Door"), windows: openings("Window"), rooms };
  const unreadable = elements.filter((one) => !one.details).map(({ kind, id, guid }) => ({ kind, id, guid }));
  return { lists, unreadable, findings: Object.fromEntries(Object.entries(lists).map(([name, rows]) => [name, findingsOf(name, rows)])) };
}

/** The rooms on both sides of an opening, from its middle, or beside it where a partition meets the middle. Archicad's own link between them is missing in some models. */
function roomsBeside(rooms, wall, offsets, story) {
  if (wall.arcAngle || wall.geometryType === "Polygonal") return [];
  const [[x1, y1], [x2, y2]] = [point(wall.begCoordinate), point(wall.endCoordinate)];
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (!length) return [];
  const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
  const reach = Math.max(wall.begThickness ?? 0, wall.endThickness ?? 0) + Math.abs(wall.offset ?? 0) + 0.3;
  const found = new Set();
  const nearest = (side, offset) => {
    for (let away = 0.02; away <= reach; away += 0.02) {
      const at = [x1 + dx * offset - dy * away * side, y1 + dy * offset + dx * away * side];
      const room = rooms.find((one) => one.story === story && isIn(at, one));
      if (room) return room;
    }
    return null;
  };
  for (const side of [1, -1]) {
    const room = offsets.reduce((before, offset) => before ?? nearest(side, offset), null);
    if (room) found.add(room);
  }
  return [...found].sort((a, b) => natural(a.values.number, b.values.number));
}

function isIn([x, y], { box: [left, low, right, high], outline, holes }) {
  if (x < left || x > right || y < low || y > high) return false;
  const inside = (corners) => corners.reduce((within, [x1, y1], index) => {
    const [x2, y2] = corners[(index + 1) % corners.length];
    return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !within : within;
  }, false);
  return inside(outline) && !holes.some(inside);
}

function findingsOf(name, rows) {
  const numberOf = ({ values }) => (name === "rooms" ? values.number : values.id);
  const alike = (keyOf) => {
    const by = new Map();
    for (const one of rows) if (keyOf(one)) by.set(keyOf(one), [...(by.get(keyOf(one)) ?? []), one.guid]);
    return [...by].filter(([, guids]) => guids.length > 1).map(([key, guids]) => ({ key, guids }));
  };
  return {
    sameNumber: alike(numberOf).map(({ key, guids }) => ({ number: key, guids })),
    withoutNumber: rows.filter((one) => !numberOf(one)).map(({ guid }) => guid),
    ...(name === "rooms" ? {} : { withoutRoom: rows.filter(({ values }) => !values.room).map(({ guid }) => guid), onTopOfEachOther: alike(({ place }) => place).map(({ guids }) => guids) }),
  };
}

export default async function () {
  const { groups, findings, unreadable } = await readModel(sampleModel());
  return { groups: groups.map(({ key, total }) => ({ key, total })), findings, unreadable };
}
$f_fa480a55$, 'UTF8'), 11440, 'fa480a55a0b4f6edd5616782df72e30156cebb4cc4c4d7ed01665021273300b4', true),
  ('scripts/sample-model.js', convert_to($f_93e00572$const id = (letter, number) => `${letter}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const at = (x, y) => ({ x, y });
const [BRICK, CONCRETE] = [id("A", 1), id("A", 2)];

const wall = (number, line, thickness) => ({ guid: id("B", number), type: "Wall", id: `W${number}`, details: { geometryType: "Straight", begCoordinate: at(line[0], line[1]), endCoordinate: at(line[2], line[3]), begThickness: thickness, endThickness: thickness, offset: 0, buildingMaterialId: { guid: BRICK } }, quantities: { length: Math.hypot(line[2] - line[0], line[3] - line[1]), referenceSideSurface: 24, volume: 24 * thickness } });
const opening = (type, number, owner, centerOffset, width, height, part) => ({ guid: id(type === "Door" ? "C" : "D", number), type, id: `${type === "Door" ? "T" : "F"}${number}`, details: { libPart: { name: part }, ownerElementId: { guid: id("B", owner) }, centerOffset, width, height, sillHeight: type === "Door" ? 0 : 0.9 } });
const room = (number, name, [x1, y1, x2, y2]) => ({ guid: id("E", number), type: "Zone", id: "", details: { numberStr: `0.0${number}`, name, height: 3, polygonOutline: [at(x1, y1), at(x2, y1), at(x2, y2), at(x1, y2)], holes: [] }, quantities: { netArea: (x2 - x1) * (y2 - y1), netPerimeter: 2 * (x2 - x1 + y2 - y1) } });

export const sampleElements = () => [
  wall(1, [0, 0, 12, 0], 0.4), wall(2, [12, 0, 12, 8], 0.4), wall(3, [12, 8, 0, 8], 0.4), wall(4, [0, 8, 0, 0], 0.4), wall(5, [0, 6, 12, 6], 0.2),
  opening("Door", 1, 5, 2, 0.9, 2.1, "Door 1"), opening("Door", 2, 5, 9, 0.9, 2.1, "Door 1"),
  ...[2, 5, 8].map((offset, index) => opening("Window", index + 1, 1, offset, 1.5, 1.8, "Window 2")),
  room(1, "Classroom", [0.4, 0.4, 11.6, 5.9]), room(2, "Corridor", [0.4, 6.1, 11.6, 7.6]),
  { guid: id("F", 1), type: "Slab", id: "S1", details: { thickness: 0.3, buildingMaterialId: { guid: CONCRETE } }, quantities: { topSurface: 96, volume: 28.8 } },
];

/** Answers like cad-read on a small model, to try the scripts without Archicad. */
export function sampleModel(elements = sampleElements()) {
  const byGuid = new Map(elements.map((one) => [one.guid, one]));
  const asked = ({ elements }) => elements.map(({ elementId }) => byGuid.get(elementId.guid));
  const calls = {
    project_get_stories: () => ({ stories: [{ index: 0, name: "Ground floor", level: 0 }] }),
    elements_get_element_table: ({ filter, offset, limit }) => {
      const found = elements.filter(({ type }) => filter.types.includes(type));
      return { columns: ["guid", "ElementType"], rows: found.slice(offset, offset + limit).map(({ guid, type }) => [guid, type]), totalRowCount: found.length };
    },
    elements_get_details_of_elements: (args) => ({ detailsOfElements: asked(args).map(({ type, id, details }) => ({ type, id, floorIndex: 0, details })) }),
    elements_get_quantities_of_elements: (args) => ({ quantitiesOfElements: asked(args).map(({ quantities }) => ({ quantities })) }),
    attributes_get_attributes_by_type: ({ attributeType }) => ({ attributes: attributeType === "BuildingMaterial" ? [{ attributeId: { guid: BRICK }, name: "Brick" }, { attributeId: { guid: CONCRETE }, name: "Concrete" }] : [] }),
  };
  return async ({ view, name, arguments: args, types, columns }) => {
    if (view === "call") return { answer: structuredClone(calls[name](args)), nextPageToken: null };
    const rows = elements.filter(({ type }) => types.includes(type)).map(({ guid, properties = {} }) => ({ guid, values: Object.fromEntries(columns.map((column) => [column, properties[column] ?? null])) }));
    return { rows, total: rows.length };
  };
}

export default async function () {
  return { elements: sampleElements().length };
}
$f_93e00572$, 'UTF8'), 3685, '93e0057239a827e57a8db3dfdb61c02e2d82e7280b68e66904683decb13e883d', true),
  ('scripts/words.js', convert_to($f_de9b74a9$/** The words of the sheets by language; `words` of modelLists replaces any of them. */
export const WORDS = {
  en: {
    counts: "Count", doors: "Doors", windows: "Windows", rooms: "Rooms", gone: "Removed", total: "Total", asOf: "As of", unnamed: "unnamed", notes: "Notes",
    element: "Element", size: "Size", count: "Number", length: "Length (m)", area: "Area (m²)", volume: "Volume (m³)",
    id: "No.", number: "No.", name: "Name", room: "Room", roomOpposite: "Room opposite", width: "Width (m)", height: "Height (m)", sillHeight: "Sill (m)", wall: "Wall", wallThickness: "Wall thickness (m)", perimeter: "Perimeter (m)", windowArea: "Window area (m²)",
    list: "List", removedOn: "Removed on",
    kinds: { Door: "Doors", Window: "Windows", Skylight: "Skylights", Opening: "Openings", CurtainWall: "Curtain walls", Wall: "Walls", Slab: "Slabs", Roof: "Roofs", Shell: "Shells", Column: "Columns", Beam: "Beams", Stair: "Stairs", Railing: "Railings", Object: "Objects", Lamp: "Lamps", Mesh: "Terrain", Morph: "Morphs", Zone: "Rooms" },
  },
  de: {
    counts: "Zählung", doors: "Türliste", windows: "Fensterliste", rooms: "Raumliste", gone: "Entfallen", total: "Gesamt", asOf: "Stand", unnamed: "ohne Bezeichnung", notes: "Anmerkung",
    element: "Bauteil", size: "Größe", count: "Anzahl", length: "Länge (m)", area: "Fläche (m²)", volume: "Volumen (m³)",
    id: "Nr.", number: "Nr.", name: "Name", room: "Raum", roomOpposite: "Raum gegenüber", width: "Breite (m)", height: "Höhe (m)", sillHeight: "Parapet (m)", wall: "Wand", wallThickness: "Wandstärke (m)", perimeter: "Umfang (m)", windowArea: "Fensterfläche (m²)",
    list: "Liste", removedOn: "Entfallen am",
    kinds: { Door: "Türen", Window: "Fenster", Skylight: "Dachfenster", Opening: "Öffnungen", CurtainWall: "Fassaden", Wall: "Wände", Slab: "Decken", Roof: "Dächer", Shell: "Schalen", Column: "Stützen", Beam: "Träger", Stair: "Treppen", Railing: "Geländer", Object: "Objekte", Lamp: "Leuchten", Mesh: "Gelände", Morph: "Morphs", Zone: "Räume" },
  },
};

export default async function () {
  return Object.keys(WORDS);
}
$f_de9b74a9$, 'UTF8'), 2122, 'de9b74a995df6947beb19d0b1af8719135871b5f7814e4f6d9a0dc09e8260782', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'model-lists'
  AND "platform_skills"."revision" = 'f201d3a25f20e7a7029cc421209b6b8aabf6e29c7b7f9ea4e4c3612c4ee06610'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'model-lists' AND "created_by" = 'migration' AND "revision" = 'f201d3a25f20e7a7029cc421209b6b8aabf6e29c7b7f9ea4e4c3612c4ee06610'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
-- office-rooms: 2 files, revision 494160955de0d2ac5c8b915f2cfcc6d15e51de5c755369a7af36dd48461617e6
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-rooms',
  $s_60cf6a02$Drawing a whole room, such as a classroom, into the model open in Archicad? From the favorites and the room recipes of this office.$s_60cf6a02$,
  $s_9d9017dc$# A room from the office's components

An office draws the same rooms again and again, with walls, doors and windows it has settled on. In Archicad these components are its favorites; what a kind of room is made of is its recipe. Read `open-model` too: it says how a change to the model is proposed.

## The recipe

- Look for it first among the skills of the office and of the project: the favorites, the clear measures and how many openings, by kind of room. What the person says now wins over it.
- Without one, read the favorites of the model with cad-read `view: call`, `favorites_get_favorites_by_type` for `Wall`, `Window`, `Door` and `Zone`, or a room of this kind that already stands in the model, and ask the person once which to take. Never fill a gap with a favorite whose name only sounds right.
- Once a room is drawn as they want it, offer to keep the recipe as a skill of the office, so that the next one needs a single sentence.

## The room

`roomSteps` in [`scripts/room.js`](scripts/room.js) turns the recipe into the `steps` of a change: four walls with their inner face on the clear measures, windows, doors and the zone, and says when an opening does not fit. It draws rectangles; another shape, furniture or a floor are further steps.

```js
import { roomSteps } from "/workspace/skills/office-rooms/scripts/room.js"
export default async () => roomSteps({ origin: [0, 0], story: 0, width: 9, depth: 7.5, height: 3.2, windowSide: "north", walls: { window: "…", corridor: "…", sides: "…" }, openings: [{ type: "window", wall: "window", favorite: "…", width: 2.2, height: 1.8, sill: 0.9, count: 3 }], zone: { favorite: "…", name: "…", number: "…" } })
```

- `origin` is the inner south-west corner. Look at what stands there before you choose it, and say in the `cautions` what the room would meet.
- Hand `steps` as they are to `cad-change` `act: preview`, as one change: the person sees the room before it is drawn, and takes it back in one step.
- `pieces` are the lengths and numbers by component, for the bill of quantities. `windowToFloor` is the opening over the floor area, not the glass: no rule was checked with it.$s_9d9017dc$,
  $s_90323c20${"title":"Rooms from the office's components"}$s_90323c20$::jsonb,
  true, 'always', '494160955de0d2ac5c8b915f2cfcc6d15e51de5c755369a7af36dd48461617e6', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_bbf924b8$---
name: office-rooms
description: Drawing a whole room, such as a classroom, into the model open in Archicad? From the favorites and the room recipes of this office.
metadata:
  title: Rooms from the office's components
---

# A room from the office's components

An office draws the same rooms again and again, with walls, doors and windows it has settled on. In Archicad these components are its favorites; what a kind of room is made of is its recipe. Read `open-model` too: it says how a change to the model is proposed.

## The recipe

- Look for it first among the skills of the office and of the project: the favorites, the clear measures and how many openings, by kind of room. What the person says now wins over it.
- Without one, read the favorites of the model with cad-read `view: call`, `favorites_get_favorites_by_type` for `Wall`, `Window`, `Door` and `Zone`, or a room of this kind that already stands in the model, and ask the person once which to take. Never fill a gap with a favorite whose name only sounds right.
- Once a room is drawn as they want it, offer to keep the recipe as a skill of the office, so that the next one needs a single sentence.

## The room

`roomSteps` in [`scripts/room.js`](scripts/room.js) turns the recipe into the `steps` of a change: four walls with their inner face on the clear measures, windows, doors and the zone, and says when an opening does not fit. It draws rectangles; another shape, furniture or a floor are further steps.

```js
import { roomSteps } from "/workspace/skills/office-rooms/scripts/room.js"
export default async () => roomSteps({ origin: [0, 0], story: 0, width: 9, depth: 7.5, height: 3.2, windowSide: "north", walls: { window: "…", corridor: "…", sides: "…" }, openings: [{ type: "window", wall: "window", favorite: "…", width: 2.2, height: 1.8, sill: 0.9, count: 3 }], zone: { favorite: "…", name: "…", number: "…" } })
```

- `origin` is the inner south-west corner. Look at what stands there before you choose it, and say in the `cautions` what the room would meet.
- Hand `steps` as they are to `cad-change` `act: preview`, as one change: the person sees the room before it is drawn, and takes it back in one step.
- `pieces` are the lengths and numbers by component, for the bill of quantities. `windowToFloor` is the opening over the floor area, not the glass: no rule was checked with it.
$f_bbf924b8$, 'UTF8'), 2389, 'bbf924b8d30569a3f53284049f95ac9071bd3cf0bb84f262411c1ecb24d39eef', true),
  ('scripts/room.js', convert_to($f_bedd27e2$const SIDES = ["south", "east", "north", "west"];
const CORNER_CLEARANCE = 0.1;
const millimetres = (value) => Math.round(value * 1000) / 1000;
const xy = ([x, y]) => ({ x: millimetres(x), y: millimetres(y) });

/**
 * The steps of cad-change that draw a rectangular room from the office's favorites, and what the room amounts to.
 * origin       the inner south-west corner, in model metres; story the index of its story
 * width        clear length of the window wall; depth the clear depth behind it; height the clear height
 * windowSide   the side the window wall faces: "south", "east", "north" or "west"
 * walls        a favorite each for window, corridor and sides (or left and right, seen facing the windows from inside)
 * openings     { type: "window" | "door", wall, favorite, width, height, sill, count } spread evenly, or `fromLeft` / `fromRight`: the clear distance to that corner, seen from inside
 * zone         { favorite, name, number }
 */
export function roomSteps({ origin = [0, 0], story, width, depth, height, windowSide = "south", walls, openings = [], zone }) {
  const facing = SIDES.indexOf(windowSide);
  if (facing < 0) throw new Error(`windowSide is one of ${SIDES.join(", ")}.`);
  for (const [name, value] of Object.entries({ width, depth, height })) if (!(value > 0)) throw new Error(`${name} is a length in metres.`);
  if (!Number.isInteger(story)) throw new Error("story is the index from the overview of the model.");
  const [sizeX, sizeY] = facing % 2 ? [depth, width] : [width, depth];
  const [x, y] = origin;
  const corners = [[x, y], [x + sizeX, y], [x + sizeX, y + sizeY], [x, y + sizeY]];
  const role = (index) => ["window", "left", "corridor", "right"][(index - facing + 4) % 4];
  const sides = corners.map((beg, index) => {
    const end = corners[(index + 1) % 4];
    const favorite = walls[role(index)] ?? walls.sides;
    if (!favorite) throw new Error(`Name a favorite for the ${role(index)} wall.`);
    return { role: role(index), favorite, beg, end, length: Math.hypot(end[0] - beg[0], end[1] - beg[1]) };
  });

  const holes = openings.flatMap((opening) => {
    const at = sides.findIndex((side) => side.role === opening.wall);
    if (at < 0) throw new Error(`An opening stands in the window, corridor, left or right wall, not in "${opening.wall}".`);
    if (!["window", "door"].includes(opening.type) || !opening.favorite || !(opening.width > 0) || !(opening.height > 0)) throw new Error("An opening names its type, favorite, width and height.");
    if ((opening.sill ?? 0) + opening.height > height) throw new Error(`${opening.favorite} ends ${millimetres((opening.sill ?? 0) + opening.height)} m above the floor, the room is ${height} m high.`);
    return centres(opening, sides[at].length).map((fromLeft) => ({ ...opening, at, fromLeft }));
  });
  sides.forEach((side, at) => refuseWhatDoesNotFit(side, holes.filter((hole) => hole.at === at)));

  const made = (type) => holes.filter((hole) => hole.type === type).map((hole) => ({
    favoriteName: hole.favorite,
    ownerWallId: { resultOf: { commandIndex: 0, path: `elements[${hole.at}].elementId` } },
    centerOffset: millimetres(sides[hole.at].length - hole.fromLeft),
    width: hole.width, height: hole.height, ...(hole.sill === undefined ? {} : { sillHeight: hole.sill }),
  }));
  const steps = [
    { command: "elements_create_walls", params: { wallsData: sides.map(({ favorite, beg, end }) => ({ favoriteName: favorite, begCoordinate: xy(beg), endCoordinate: xy(end), floorIndex: story, zCoordinate: 0, height, referenceLineLocation: "Inside", flipped: true })) } },
    { command: "elements_create_windows", params: { windowsData: made("window") } },
    { command: "elements_create_doors", params: { doorsData: made("door") } },
    { command: "elements_create_zones", params: { zonesData: [{ favoriteName: zone.favorite, name: zone.name, numberStr: String(zone.number), floorIndex: story, height, stampPosition: xy([x + sizeX / 2, y + sizeY / 2]), geometry: { polygonCoordinates: corners.map(xy) } }] } },
  ].filter(({ params }) => Object.values(params)[0].length);

  const floor = width * depth;
  const windows = holes.filter(({ type }) => type === "window").reduce((sum, hole) => sum + hole.width * hole.height, 0);
  const pieces = new Map();
  const add = (favorite, unit, amount) => pieces.set(favorite, { favorite, unit, amount: millimetres((pieces.get(favorite)?.amount ?? 0) + amount) });
  for (const side of sides) add(side.favorite, "m", side.length);
  for (const hole of holes) add(hole.favorite, "pcs", 1);
  return { steps, floorArea: millimetres(floor), windowArea: millimetres(windows), windowToFloor: millimetres(windows / floor), pieces: [...pieces.values()] };
}

function centres({ favorite, width, count = 1, fromLeft, fromRight }, length) {
  if (!Number.isInteger(count) || count < 1) throw new Error(`The count of ${favorite} is a whole number from 1.`);
  if (fromLeft !== undefined || fromRight !== undefined) {
    if (count > 1) throw new Error(`${favorite}: a distance to a corner places one opening. Name each by its own.`);
    return [fromLeft !== undefined ? fromLeft + width / 2 : length - fromRight - width / 2];
  }
  const gap = (length - count * width) / (count + 1);
  return Array.from({ length: count }, (_, index) => gap + width / 2 + index * (gap + width));
}

function refuseWhatDoesNotFit({ role, length }, holes) {
  let edge = CORNER_CLEARANCE;
  for (const { favorite, width, fromLeft } of [...holes].sort((a, b) => a.fromLeft - b.fromLeft)) {
    if (fromLeft - width / 2 < edge - 1e-9 || fromLeft + width / 2 > length - CORNER_CLEARANCE + 1e-9) throw new Error(`${favorite} does not fit into the ${role} wall, ${millimetres(length)} m long: it meets a corner or another opening.`);
    edge = fromLeft + width / 2;
  }
}

export default async function () {
  return roomSteps({
    story: 0, width: 9, depth: 7.5, height: 3.2, windowSide: "north",
    walls: { window: "Exterior wall 36", corridor: "Interior wall 20", sides: "Partition 15" },
    openings: [{ type: "window", wall: "window", favorite: "Classroom window", width: 2.2, height: 1.8, sill: 0.9, count: 3 }, { type: "door", wall: "corridor", favorite: "Classroom door", width: 1.1, height: 2.2, fromLeft: 0.3 }],
    zone: { favorite: "Teaching", name: "Classroom", number: "1.01" },
  });
}
$f_bedd27e2$, 'UTF8'), 6349, 'bedd27e283dea0b48eb9eb2fa3df29bd993de70377d42d846f574d2d0646afdb', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'office-rooms'
  AND "platform_skills"."revision" = '494160955de0d2ac5c8b915f2cfcc6d15e51de5c755369a7af36dd48461617e6'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'office-rooms' AND "created_by" = 'migration' AND "revision" = '494160955de0d2ac5c8b915f2cfcc6d15e51de5c755369a7af36dd48461617e6'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

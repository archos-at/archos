-- 0419: the platform skill tender-brief turns the documents of a tender or competition
-- into a checked room programme with deadlines and rules, each line with its source.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- tender-brief: 6 files, revision a06e341aa85c6533a4587f076d7bbb17439ae6f84fd88dd372a5c395b9143d3b
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'tender-brief',
  $s_dd83dbf3$Ausschreibung, Auslobung, Wettbewerb or a client's brief, often only a link? Fetches the documents and turns them into a checked room programme (Raumprogramm) with areas, deadlines and binding rules, each line with its source, as an answer and as Excel.$s_dd83dbf3$,
  $s_85296e44$# From a tender to the room programme

Before an office draws a line it spends days on the documents of a competition or tender: which rooms, how large, by when, and what gets an entry excluded. A figure read wrong here stands in every plan after. So every line names its place in the documents, code adds up the areas, and what is unclear is asked. This ends at the room programme. Arranging rooms is the architect's work.

## Get the documents

1. **A link:** read the page the person sent with the tool you have for web pages, and note the address of each file it links; follow a link on it when the documents are one page further. No such tool: ask for the addresses of the files themselves.
2. Say what you found and what is missing. Usually it takes the brief, the room programme, the site plan, and every later answer to questions or correction. A page that asks for a sign-in cannot be read: ask the person to download the files and drop them here.
3. **Into a project:** `document-upload` `as: web` with the `projectId` and the `links`. No project yet: propose `project-create` first, with the name and address the documents give. Each waits for the person's yes, so the reading goes on in the next turn. `failed` in the answer names what a person has to fetch.
4. Files already in the chat or the project need none of this.

Wait until the files are read (`document-get` `view: status`). A page you only read on the web is a source too, but the filed document counts.

## Read

Read the room programme whole, table by table, not by search: a search leaves out rows. A workbook is read in the run itself. Then the deadlines, the rules and the later answers. **A later correction beats the brief**: take the new value and name both places in `note`.

Write down what stands there, nothing else:

- An area as printed, as text: `"1.250,50"`. The script reads it. Not given stays `null`.
- `count` rooms of `area` each; `total` only when the document prints one. An empty count is `null`, never 1.
- `kind` is what the document calls the area (NF, NUF, BGF, usable, gross). Never convert one into another.
- A sum the document prints goes into `stated`, so it can be compared. A total that leaves something out, usually the outdoor areas, names what it covers in `groups`.
- `rules` are what the documents demand: `must` for what excludes or binds, otherwise `should`. In their words, not from building law.
- Every line has `source`: `{ file, page, quote }`, the quote word for word. A sheet and row do for a workbook.

## Check

```js
import { checked, overview, writeProgramme } from "/workspace/skills/tender-brief/scripts/programme.js"
const read = {
  rooms: [{ no: "1.01", group: "Teaching", name: "Classroom", count: 8, area: "63,0", total: "504", kind: "NF", needs: "next to a group room", source: { file: "Programme.pdf", page: 4, quote: "Classroom 8 63,0 504" } }],
  stated: [{ group: "Teaching", area: "504", source: { file: "Programme.pdf", page: 4, quote: "Subtotal 504" } }, { area: "3.120", source: { file: "Programme.pdf", page: 6, quote: "Total 3.120" } }],
  deadlines: [{ what: "Submission of the plans", date: "2026-03-14", time: "16:00", source: { file: "Brief.pdf", page: 2, quote: "14.03.2026, 16:00" } }],
  rules: [{ topic: "Height", text: "No more than three storeys", must: true, source: { file: "Brief.pdf", page: 11, quote: "maximal drei Geschosse" } }],
}
export default async () => {
  const found = checked(read, { today: "<today>" })
  await writeProgramme(found, { file: "/workspace/Raumprogramm.xlsx", project: "<project>", language: "de" })
  return overview(found)
}
```

Then have the quotes checked: `document-find` `mode: quotes`. A quote that does not stand there means the line is read again, not that the quote is changed.

`open` in the answer is what does not add up. Look at the place once more before you ask: `sumDiffers` is often a row you missed.

| `open` | What it means |
|---|---|
| `sumDiffers`, `rowDiffers` | The printed sum is not what the rooms add up to |
| `noArea`, `noCount`, `range`, `unclearNumber` | No fixed area or count: it is left out of the sums. `1.250` can be both 1250 and 1.25 |
| `mixedKinds` | Net and gross areas stand in one programme; they are summed apart |
| `twice` | The same number, or the same room in one group, twice |
| `noSource` | A line nobody can look up: find its place or leave it out |
| `past`, `noDate` | A deadline that is over, or has no date |

## What to say

First the submission date and what is due then. Then the sum of the areas and the groups with theirs, then the rules that exclude an entry, then what is open, as questions the person can put to the awarding body, with the last day for questions. Not every room: that is what the workbook is for. Offer to file it in the project, and the deadlines as tasks. Say which documents you did not have.$s_85296e44$,
  $s_8de9820a${"title":"From a tender to the room programme"}$s_8de9820a$::jsonb,
  true, 'always', 'a06e341aa85c6533a4587f076d7bbb17439ae6f84fd88dd372a5c395b9143d3b', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_7f001de4$---
name: tender-brief
description: Ausschreibung, Auslobung, Wettbewerb or a client's brief, often only a link? Fetches the documents and turns them into a checked room programme (Raumprogramm) with areas, deadlines and binding rules, each line with its source, as an answer and as Excel.
metadata:
  title: From a tender to the room programme
---

# From a tender to the room programme

Before an office draws a line it spends days on the documents of a competition or tender: which rooms, how large, by when, and what gets an entry excluded. A figure read wrong here stands in every plan after. So every line names its place in the documents, code adds up the areas, and what is unclear is asked. This ends at the room programme. Arranging rooms is the architect's work.

## Get the documents

1. **A link:** read the page the person sent with the tool you have for web pages, and note the address of each file it links; follow a link on it when the documents are one page further. No such tool: ask for the addresses of the files themselves.
2. Say what you found and what is missing. Usually it takes the brief, the room programme, the site plan, and every later answer to questions or correction. A page that asks for a sign-in cannot be read: ask the person to download the files and drop them here.
3. **Into a project:** `document-upload` `as: web` with the `projectId` and the `links`. No project yet: propose `project-create` first, with the name and address the documents give. Each waits for the person's yes, so the reading goes on in the next turn. `failed` in the answer names what a person has to fetch.
4. Files already in the chat or the project need none of this.

Wait until the files are read (`document-get` `view: status`). A page you only read on the web is a source too, but the filed document counts.

## Read

Read the room programme whole, table by table, not by search: a search leaves out rows. A workbook is read in the run itself. Then the deadlines, the rules and the later answers. **A later correction beats the brief**: take the new value and name both places in `note`.

Write down what stands there, nothing else:

- An area as printed, as text: `"1.250,50"`. The script reads it. Not given stays `null`.
- `count` rooms of `area` each; `total` only when the document prints one. An empty count is `null`, never 1.
- `kind` is what the document calls the area (NF, NUF, BGF, usable, gross). Never convert one into another.
- A sum the document prints goes into `stated`, so it can be compared. A total that leaves something out, usually the outdoor areas, names what it covers in `groups`.
- `rules` are what the documents demand: `must` for what excludes or binds, otherwise `should`. In their words, not from building law.
- Every line has `source`: `{ file, page, quote }`, the quote word for word. A sheet and row do for a workbook.

## Check

```js
import { checked, overview, writeProgramme } from "/workspace/skills/tender-brief/scripts/programme.js"
const read = {
  rooms: [{ no: "1.01", group: "Teaching", name: "Classroom", count: 8, area: "63,0", total: "504", kind: "NF", needs: "next to a group room", source: { file: "Programme.pdf", page: 4, quote: "Classroom 8 63,0 504" } }],
  stated: [{ group: "Teaching", area: "504", source: { file: "Programme.pdf", page: 4, quote: "Subtotal 504" } }, { area: "3.120", source: { file: "Programme.pdf", page: 6, quote: "Total 3.120" } }],
  deadlines: [{ what: "Submission of the plans", date: "2026-03-14", time: "16:00", source: { file: "Brief.pdf", page: 2, quote: "14.03.2026, 16:00" } }],
  rules: [{ topic: "Height", text: "No more than three storeys", must: true, source: { file: "Brief.pdf", page: 11, quote: "maximal drei Geschosse" } }],
}
export default async () => {
  const found = checked(read, { today: "<today>" })
  await writeProgramme(found, { file: "/workspace/Raumprogramm.xlsx", project: "<project>", language: "de" })
  return overview(found)
}
```

Then have the quotes checked: `document-find` `mode: quotes`. A quote that does not stand there means the line is read again, not that the quote is changed.

`open` in the answer is what does not add up. Look at the place once more before you ask: `sumDiffers` is often a row you missed.

| `open` | What it means |
|---|---|
| `sumDiffers`, `rowDiffers` | The printed sum is not what the rooms add up to |
| `noArea`, `noCount`, `range`, `unclearNumber` | No fixed area or count: it is left out of the sums. `1.250` can be both 1250 and 1.25 |
| `mixedKinds` | Net and gross areas stand in one programme; they are summed apart |
| `twice` | The same number, or the same room in one group, twice |
| `noSource` | A line nobody can look up: find its place or leave it out |
| `past`, `noDate` | A deadline that is over, or has no date |

## What to say

First the submission date and what is due then. Then the sum of the areas and the groups with theirs, then the rules that exclude an entry, then what is open, as questions the person can put to the awarding body, with the last day for questions. Not every room: that is what the workbook is for. Offer to file it in the project, and the deadlines as tasks. Say which documents you did not have.
$f_7f001de4$, 'UTF8'), 5215, 'f13cfe15b45ff79194d3258b87529add2981e5685e24091416e8117581fec05d', true),
  ('scripts/numbers.js', convert_to($f_157803a0$const NUMBER = /^\d[\d.,'’\s]*$/;

/** What a printed area says: a value, a range, or a number that can be read two ways ("1.250"). */
export function areaOf(printed) {
  if (printed === null || printed === undefined || printed === "") return { value: null, why: "noArea" };
  if (typeof printed === "number") return Number.isFinite(printed) && printed >= 0 ? { value: printed } : { value: null, why: "noArea" };
  const text = String(printed).replace(/(m²|m2|qm|sqm)\s*$/i, "").replace(/^\s*(ca\.?|rd\.?|approx\.?|~)\s*/i, "").trim();
  if (/\d\s*(-|–|bis|to)\s*\d/i.test(text)) return { value: null, why: "range" };
  if (!NUMBER.test(text)) return { value: null, why: /\d/.test(text) ? "unclearNumber" : "noArea" };
  const digits = text.replace(/['’\s]/g, "");
  const marks = digits.match(/[.,]/g) ?? [];
  if (!marks.length) return positive(digits);
  const last = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  const behind = digits.length - last - 1;
  const [whole, rest] = [digits.slice(0, last), digits.slice(last + 1)];
  if (new Set(marks).size === 2) return positive(`${whole.replace(/[.,]/g, "")}.${rest}`);
  if (marks.length > 1) return behind === 3 ? positive(digits.replace(/[.,]/g, "")) : { value: null, why: "unclearNumber" };
  if (behind === 3 && !/^0/.test(whole)) return { value: null, why: "unclearNumber", readings: [Number(whole + rest), Number(`${whole}.${rest}`)] };
  return positive(`${whole}.${rest}`);
}

const positive = (text) => (Number.isFinite(Number(text)) ? { value: Number(text) } : { value: null, why: "unclearNumber" });

/** One way of writing in the whole programme settles the numbers that could be read two ways. */
export function thousandsMark(printed) {
  const marks = new Set();
  for (const one of printed) {
    const text = String(one ?? "").replace(/[^\d.,]/g, "");
    const decimal = /\d([.,])\d{1,2}$/.exec(text)?.[1];
    if (decimal) marks.add(decimal === "," ? "." : ",");
  }
  return marks.size === 1 ? [...marks][0] : null;
}

export function areaIn(printed, thousands) {
  const read = areaOf(printed);
  if (!read.readings || !thousands) return read;
  return { value: read.readings[String(printed).includes(thousands) ? 0 : 1] };
}

export const round = (value) => Math.round(value * 100) / 100;

export default async function () {
  return ["63,0", "1.250,50", "1.250", "15–20", "—"].map((text) => areaOf(text));
}
$f_157803a0$, 'UTF8'), 2411, '157803a0cdd20af6ad56461c735bd622d3d1b1cf451c55abeeb49a684d560329', true),
  ('scripts/programme.js', convert_to($f_b95e8912$import { areaIn, round, thousandsMark } from "/workspace/skills/tender-brief/scripts/numbers.js";
import { SAMPLE } from "/workspace/skills/tender-brief/scripts/sample.js";

const DAY = /^\d{4}-\d\d-\d\d$/;
const plain = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const located = ({ source } = {}) => Boolean(source?.file && (source.quote || source.row) && (source.page || source.sheet || source.row || /^https:/.test(source.file)));
const sumOf = (rooms) => round(rooms.reduce((sum, { total }) => sum + (total ?? 0), 0));

/** Printed areas are rounded, so a sum of many rows may be off by half of the last digit of each. */
const agrees = (left, right, rows) => Math.abs(left - right) <= Math.max(0.05, 0.05 * rows);

function roomOf(given, thousands, open) {
  const { value: area, why, readings } = areaIn(given.area, thousands);
  const count = given.count === undefined ? 1 : given.count;
  const where = { no: given.no ?? null, group: given.group ?? null, name: given.name, source: given.source ?? null };
  if (count !== null && (!Number.isInteger(count) || count < 0)) throw new Error(`rooms: "${given.name}" has the count ${given.count}; give a whole number, or null where the document leaves it empty.`);
  const printed = areaIn(given.total, thousands).value;
  const total = area === null || count === null ? printed : round(area * count);
  if (count === null) open.push({ what: "noCount", ...where, printed: given.total ?? null });
  else if (total === null) open.push({ what: why, ...where, printed: given.area ?? null, ...(readings ? { readings } : {}) });
  if (area !== null && count !== null && printed !== null && !agrees(total, printed, count)) open.push({ what: "rowDiffers", ...where, printed, added: total });
  return { ...where, count, area, total, kind: given.kind ?? null, needs: given.needs ?? null, note: given.note ?? null };
}

function doubles(rooms) {
  const seen = new Map();
  const found = [];
  for (const room of rooms) {
    const key = room.no ? `no ${plain(room.no)}` : `${plain(room.group)}|${plain(room.name)}`;
    if (seen.has(key)) found.push({ what: "twice", no: room.no, group: room.group, name: room.name, other: seen.get(key).name, source: room.source });
    else seen.set(key, room);
  }
  return found;
}

function sumsBeside(stated, rooms, thousands) {
  return stated.flatMap((one) => {
    const { value: printed, why } = areaIn(one.area, thousands);
    const group = one.group ?? null;
    const covered = (one.groups ?? (group === null ? [] : [group])).map(plain);
    if (printed === null) return [{ what: why, name: null, group, printed: one.area ?? null, source: one.source ?? null }];
    const meant = rooms.filter((room) => (!covered.length || covered.includes(plain(room.group))) && (!one.kind || room.kind === one.kind));
    if (!meant.length) return [{ what: "sumWithoutRooms", group, printed, source: one.source ?? null }];
    const added = sumOf(meant);
    return agrees(added, printed, meant.length) ? [] : [{ what: "sumDiffers", group, printed, added, difference: round(added - printed), withoutArea: meant.filter(({ total }) => total === null).length, source: one.source ?? null }];
  });
}

function deadlinesOf(deadlines, today, open) {
  const listed = deadlines.map((one) => {
    const date = DAY.test(one.date ?? "") ? one.date : null;
    if (!date) open.push({ what: "noDate", name: one.what, printed: one.date ?? null, source: one.source ?? null });
    else if (today && date < today) open.push({ what: "past", name: one.what, printed: date, source: one.source ?? null });
    return { what: one.what, date, time: one.time ?? null, note: one.note ?? null, source: one.source ?? null };
  });
  return listed.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || (a.time ?? "").localeCompare(b.time ?? ""));
}

/** Adds up what was read and says what does not fit. `today` is a day such as "2026-01-31". */
export function checked({ rooms = [], stated = [], deadlines = [], rules = [] }, { today = null } = {}) {
  if (today !== null && !DAY.test(today)) throw new Error('today is a day such as "2026-01-31".');
  const nameless = rooms.find(({ name }) => !name);
  if (nameless) throw new Error(`rooms: a room has no name (${JSON.stringify(nameless)}).`);
  const open = [];
  const thousands = thousandsMark([...rooms.flatMap(({ area, total }) => [area, total]), ...stated.map(({ area }) => area)].filter((one) => typeof one === "string"));
  const listed = rooms.map((room) => roomOf(room, thousands, open));
  const kinds = [...new Set(listed.map(({ kind }) => kind))];
  const groups = [...new Set(listed.map(({ group }) => group))];
  if (kinds.length > 1) open.push({ what: "mixedKinds", kinds });
  open.push(...sumsBeside(stated, listed, thousands), ...doubles(listed));
  const dated = deadlinesOf(deadlines, today, open);
  for (const [list, lines] of Object.entries({ rooms, stated, deadlines, rules })) {
    for (const one of lines) if (!located(one)) open.push({ what: "noSource", list, name: one.name ?? one.what ?? one.text ?? one.group ?? null });
  }
  return {
    rooms: listed,
    groups: groups.map((group) => { const own = listed.filter((room) => room.group === group); return { group, rooms: own.reduce((sum, { count }) => sum + (count ?? 0), 0), area: sumOf(own) }; }),
    totals: kinds.map((kind) => ({ kind, area: sumOf(listed.filter((room) => room.kind === kind)) })),
    deadlines: dated,
    rules: rules.map((one) => ({ topic: one.topic ?? null, text: one.text, must: one.must === true, source: one.source ?? null })),
    open,
  };
}

/** What the answer is written from: everything but the single rooms. */
export function overview({ rooms, groups, totals, deadlines, rules, open }) {
  return { rooms: rooms.reduce((sum, { count }) => sum + (count ?? 0), 0), totals, groups, deadlines, must: rules.filter(({ must }) => must), should: rules.filter(({ must }) => !must).length, open };
}

export async function writeProgramme(found, options) {
  const { writeWorkbook } = await import("/workspace/skills/tender-brief/scripts/workbook.js");
  return writeWorkbook(found, options);
}

export default async function () {
  const found = checked(SAMPLE, { today: "2026-01-31" });
  await writeProgramme(found, { file: "/workspace/Room-programme.xlsx", project: "Sample school", language: "en" });
  return overview(found);
}
$f_b95e8912$, 'UTF8'), 6402, 'b95e8912d4e7f7e63bb0c13fe2efa769572da9d56e08f198d5d63436507848c2', true),
  ('scripts/sample.js', convert_to($f_8ff455c1$const at = (page, quote) => ({ file: "Programme.pdf", page, quote });

export const SAMPLE = {
  rooms: [
    { no: "1.01", group: "Teaching", name: "Classroom", count: 8, area: "63,0", total: "504,0", kind: "NF", needs: "next to a group room", source: at(4, "Classroom 8 63,0 504,0") },
    { no: "1.02", group: "Teaching", name: "Group room", count: 4, area: "24,5", total: "98,0", kind: "NF", source: at(4, "Group room 4 24,5 98,0") },
    { no: "2.01", group: "Shared", name: "Hall", area: "1.250", kind: "NF", needs: "opens to the yard", source: at(5, "Hall 1 1.250") },
    { no: "2.02", group: "Shared", name: "Kitchen", area: "40–50", kind: "NF", source: at(5, "Kitchen 1 40–50") },
  ],
  stated: [
    { group: "Teaching", area: "602,0", source: at(4, "Subtotal 602,0") },
    { group: "Shared", area: "1.310,0", source: at(5, "Subtotal 1.310,0") },
  ],
  deadlines: [
    { what: "Submission of the plans", date: "2026-03-14", time: "16:00", source: at(2, "14.03.2026, 16:00") },
    { what: "Last day for questions", date: "2026-01-20", source: at(2, "20.01.2026") },
  ],
  rules: [
    { topic: "Height", text: "No more than three storeys", must: true, source: at(11, "no more than three storeys") },
    { topic: "Material", text: "Timber is welcome", source: at(12, "timber is welcome") },
  ],
};

export default async function () {
  return SAMPLE.rooms.length;
}
$f_8ff455c1$, 'UTF8'), 1387, '8ff455c1bf645e002e6e25732ff204f4748c9a3e62167d84f07ae33b0c218d7e', true),
  ('scripts/words.js', convert_to($f_ffe73a28$/** The words of the workbook by language; `words` of writeProgramme replaces any of them. */
export const WORDS = {
  en: {
    programme: "Room programme", deadlines: "Deadlines", rules: "Rules", open: "Open points", asOf: "As of", other: "Other",
    no: "No.", room: "Room", count: "Count", area: "Area each (m²)", total: "Area (m²)", kind: "Kind of area", needs: "Requirements", note: "Note", source: "Source",
    what: "What", date: "Date", time: "Time", topic: "Topic", rule: "Rule", binding: "Binding", must: "must", should: "should", sum: "Sum", point: "Point", printed: "In the documents", added: "Added up", page: "p.",
    findings: { sumDiffers: "Printed sum differs", rowDiffers: "Printed row total differs", sumWithoutRooms: "Sum without rooms", noArea: "No area given", noCount: "No count given", range: "Area is a range", unclearNumber: "Number can be read two ways", mixedKinds: "Different kinds of area, summed apart", twice: "Listed twice", noSource: "No source", past: "Deadline is over", noDate: "No date" },
  },
  de: {
    programme: "Raumprogramm", deadlines: "Fristen", rules: "Vorgaben", open: "Offene Punkte", asOf: "Stand", other: "Sonstige",
    no: "Nr.", room: "Raum", count: "Anzahl", area: "Fläche je Raum (m²)", total: "Fläche (m²)", kind: "Flächenart", needs: "Anforderungen", note: "Anmerkung", source: "Quelle",
    what: "Was", date: "Datum", time: "Uhrzeit", topic: "Thema", rule: "Vorgabe", binding: "Verbindlich", must: "muss", should: "soll", sum: "Summe", point: "Punkt", printed: "In den Unterlagen", added: "Nachgerechnet", page: "S.",
    findings: { sumDiffers: "Angegebene Summe weicht ab", rowDiffers: "Angegebene Zeilensumme weicht ab", sumWithoutRooms: "Summe ohne Räume", noArea: "Keine Fläche angegeben", noCount: "Keine Anzahl angegeben", range: "Fläche ist eine Spanne", unclearNumber: "Zahl ist zweideutig", mixedKinds: "Verschiedene Flächenarten, getrennt summiert", twice: "Doppelt angeführt", noSource: "Ohne Quelle", past: "Frist ist vorbei", noDate: "Ohne Datum" },
  },
};

export default async function () {
  return Object.keys(WORDS);
}
$f_ffe73a28$, 'UTF8'), 2117, 'ffe73a28c8b989d29b59bbf7b12bf09861026a1e6ab04bd1c1ecbfb0ffaff694', true),
  ('scripts/workbook.js', convert_to($f_2ac923e7$import { writeFile } from "node:fs/promises";
import { excelDesign, excelFile, logo, place, title as sheetTitle } from "/workspace/skills/xlsx/scripts/room-schedule.js";
import { WORDS } from "/workspace/skills/tender-brief/scripts/words.js";

const [AMOUNT, WHOLE, DATE] = ["#,##0.00", "0", "dd.mm.yyyy"];
const day = (on) => (/^\d{4}-\d\d-\d\d$/.test(on ?? "") ? new Date(`${on}T00:00:00Z`) : (on ?? null));

export async function writeWorkbook(found, { file, project, language = "en", on = new Date().toISOString().slice(0, 10), words: own = {} }) {
  const words = { ...(WORDS[language] ?? WORDS.en), ...own };
  const design = await excelDesign();
  const head = { design, note: `${project} · ${words.asOf} ${new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" }).format(day(on))}` };
  const from = (source) => sourceText(source, words);

  sheetOf(head, words.programme, [
    { title: words.no, width: 9 }, { title: words.room, width: 34 }, { title: words.count, width: 9, numFmt: WHOLE }, { title: words.area, width: 13, numFmt: AMOUNT }, { title: words.total, width: 13, numFmt: AMOUNT },
    { title: words.kind, width: 13 }, { title: words.needs, width: 40 }, { title: words.note, width: 30 }, { title: words.source, width: 40 },
  ], roomRows(found, words, from));
  sheetOf(head, words.deadlines, [{ title: words.date, width: 13, numFmt: DATE }, { title: words.time, width: 10 }, { title: words.what, width: 50 }, { title: words.note, width: 36 }, { title: words.source, width: 44 }],
    found.deadlines.map((one) => ({ cells: [day(one.date), one.time, one.what, one.note, from(one.source)] })));
  sheetOf(head, words.rules, [{ title: words.topic, width: 22 }, { title: words.rule, width: 70 }, { title: words.binding, width: 13 }, { title: words.source, width: 50 }],
    [...found.rules].sort((a, b) => Number(b.must) - Number(a.must)).map((one) => ({ cells: [one.topic, one.text, one.must ? words.must : words.should, from(one.source)] })));
  if (found.open.length) {
    sheetOf(head, words.open, [{ title: words.point, width: 40 }, { title: words.room, width: 40 }, { title: words.printed, width: 20 }, { title: words.added, width: 16, numFmt: AMOUNT }, { title: words.source, width: 50 }],
      found.open.map((one) => ({ cells: [words.findings[one.what] ?? one.what, [one.no, one.name ?? one.group ?? one.kinds?.map((kind) => kind ?? "–").join(", ")].filter(Boolean).join(" ") || null, one.printed ?? null, one.added ?? null, from(one.source)] })));
  }
  await writeFile(file, await excelFile(design.workbook, design.language));
}

function sourceText(source, words) {
  if (!source) return null;
  const where = [source.file, source.sheet, source.page ? `${words.page} ${source.page}` : source.row ? `#${source.row}` : null].filter(Boolean).join(", ");
  return source.quote ? `${where}: "${source.quote}"` : where;
}

function roomRows({ rooms, groups, totals }, words, from) {
  return [
    ...groups.flatMap(({ group, area }) => {
      const own = rooms.filter((room) => room.group === group);
      const mixed = new Set(own.map(({ kind }) => kind)).size > 1;
      return [
        { band: true, cells: [group ?? words.other, null, null, null, mixed ? null : area], sums: mixed ? 0 : own.length },
        ...own.map((room) => ({ product: room.area !== null && room.count !== null, cells: [room.no, room.name, room.count, room.area, room.total, room.kind, room.needs, room.note, from(room.source)] })),
      ];
    }),
    ...totals.map(({ kind, area }) => ({ band: true, cells: [words.sum, null, null, null, area, kind], all: { kind } })),
  ];
}

function formulaOf({ sums, product, all }, at, first, last) {
  if (sums) return `SUM(E${at + 1}:E${at + sums})`;
  if (product) return `C${at}*D${at}`;
  if (all) return `SUMIFS(E${first}:E${last},B${first}:B${last},"?*",F${first}:F${last},${all.kind === null ? '"="' : `"${all.kind.replaceAll('"', '""')}"`})`;
  return null;
}

function sheetOf({ design: { styles, language, workbook }, note }, title, columns, rows) {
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
  const last = head + rows.filter(({ all }) => !all).length;
  rows.forEach((row, index) => {
    const at = head + 1 + index;
    columns.forEach(({ numFmt }, column) => {
      const [cell, value] = [sheet.getCell(at, column + 1), row.cells[column] ?? null];
      const isNumber = typeof value === "number";
      const style = row.band ? { ...styles.total, alignment: { ...styles.total.alignment, horizontal: numFmt ? "right" : "left" } } : isNumber || (numFmt && value !== null) ? styles.number : { ...styles.cell, alignment: { ...styles.cell.alignment, wrapText: true, vertical: "top" } };
      place(cell, style, isNumber || value instanceof Date ? (numFmt ?? AMOUNT) : undefined);
      const formula = column === 4 && isNumber ? formulaOf(row, at, head + 1, last) : null;
      cell.value = formula ? { formula, result: value } : value;
    });
  });
  sheet.views = [{ showGridLines: false, state: "frozen", ySplit: head }];
  sheet.pageSetup.printTitlesRow = `${head}:${head}`;
  if (language?.logo?.edge === "bottom") sheet.headerFooter.oddFooter = "&R&P / &N";
}

export default async function () {
  return { days: day("2026-01-02").toISOString() };
}
$f_2ac923e7$, 'UTF8'), 6028, '2ac923e7dc4b23ec52a89a1edcb7195b8a8748a8bd46315177ca79d45bf09a70', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'tender-brief'
  AND "platform_skills"."revision" = 'a06e341aa85c6533a4587f076d7bbb17439ae6f84fd88dd372a5c395b9143d3b'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'tender-brief' AND "created_by" = 'migration' AND "revision" = 'a06e341aa85c6533a4587f076d7bbb17439ae6f84fd88dd372a5c395b9143d3b'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

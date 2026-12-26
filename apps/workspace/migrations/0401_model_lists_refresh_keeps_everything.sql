-- 0401: a refreshed list loses nothing of the person's. Formulas on their own sheets and
-- between the lists follow the elements, comments and colours on the model's cells stay,
-- the workbook keeps its columns and its language, and the room list no longer adds up
-- doors that stand at two rooms. A wall drawn from a favorite takes no offset of it.
-- Only a skill as 0400 seeded it is edited: the scripts of one fit together, so one that
-- a person changed in Platform -> Skills is left whole.

DO $$
DECLARE
  seeded uuid[];
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  SELECT coalesce(array_agg("id"), '{}') INTO seeded
  FROM "platform_skills"
  WHERE ("name", "revision") IN (
    ('model-lists', 'f201d3a25f20e7a7029cc421209b6b8aabf6e29c7b7f9ea4e4c3612c4ee06610'),
    ('office-rooms', '494160955de0d2ac5c8b915f2cfcc6d15e51de5c755369a7af36dd48461617e6')
  );

  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('model-lists', 'SKILL.md', $o1$- **Bring it up to date**: `before` and `file`. Columns, notes, colours and formulas of theirs move along with their element, their own sheets stay. What left the model stands on a sheet of its own with the notes it had.$o1$, $n1$- **Bring it up to date**: `before` and `file`. Columns, notes, colours and formulas of theirs move along with their element, their own sheets stay. What left the model stands on a sheet of its own with the notes it had. Leave `columns` out: the workbook keeps the ones it has.$n1$),
      ('model-lists', 'SKILL.md', $o2$The totals, then only what is wrong: `findings` holds numbers given twice, elements without a number, openings without a room beside them and openings lying on each other, which count twice. `unreadable` were counted but stand in no list. A curved or polygonal wall leaves the room of its openings empty. The count covers the whole floor plan, elements on hidden layers too.$o2$, $n2$The totals, then only what is wrong: `findings` holds numbers given twice, elements without a number, openings without a room beside them and openings lying on each other, which count twice. `unreadable` were counted but stand in no list. A curved or polygonal wall leaves the room of its openings empty. The count covers the whole floor plan, elements on hidden layers too. A door between two rooms stands at both, so the room list adds up areas only.$n2$),
      ('model-lists', 'scripts/kept-sheets.js', $o3$  return { id: keyMark.slice("key:".length), sheet, position: sheet.orderNo, columns, own, rows };$o3$, $n3$  return { id: keyMark.slice("key:".length), sheet, position: sheet.orderNo, head, columns, own, rows };$n3$),
      ('model-lists', 'scripts/kept-sheets.js', $o4$export function keep(from, to, moved) {$o4$, $n4$export function keep(from, to, moves, sheet) {$n4$),
      ('model-lists', 'scripts/kept-sheets.js', $o5$  to.value = from.formula ? { formula: follow(from.formula, moved), result: from.result } : from.value;
}

const REFERENCE = /(?<![\w.!$'])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(.!])|(?<![\w.!$'])(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![\w(.!])/g;

function follow(formula, { row, column }) {
  const name = (text) => letters(column.get(numberOf(text)) ?? numberOf(text));
  return formula.split(/("(?:[^"]|"")*")/).map((part, index) => index % 2 ? part : part.replace(REFERENCE, (_, a, from, b, number, c, first, d, last) =>
    from ? `${a}${name(from)}${b}${row.get(Number(number)) ?? number}` : `${c}${name(first)}:${d}${name(last)}`)).join("");$o5$, $n5$  to.value = from.formula ? { formula: follow(from.formula, moves, sheet), result: from.result } : from.value;
}

/** What a person put on a cell whose value comes from the model: their comment and their colour. */
export function keepMarks(from, to) {
  if (from?.note) to.note = from.note;
  if (from?.fill?.pattern && from.fill.pattern !== "none") to.fill = structuredClone(from.fill);
}

export const commentOf = ({ note }) => (note?.texts ? note.texts.map(({ text }) => text).join("") : note) || null;

/** Lets the formulas of a sheet that stays follow the sheets that were written anew. */
export function followOn(sheet, moves) {
  const formulas = [];
  sheet.eachRow((row) => row.eachCell((cell) => { if (cell.formula) formulas.push([cell, cell.formula, cell.value]); }));
  const followed = formulas.map(([cell, formula, value]) => [cell, follow(formula, moves, sheet.name), value, formula]);
  if (followed.every(([, now, , formula]) => now === formula)) return;
  for (const [cell, formula, { shareType, ref, result }] of followed) cell.value = { formula, result, ...(shareType === "array" ? { shareType, ref } : {}) };
}

/** Where the lines and columns of a sheet went. `lines` are the new ones in order, each { key, band }, from row `head` + 1; `places` the new column by old one. */
export function moveOf(old, lines, head, places) {
  const was = [...old.rows].map(([key, { number }]) => ({ key, number, band: key.startsWith("band:") }));
  const now = new Map(lines.map(({ key }, index) => [key, head + 1 + index]));
  const ends = (all) => {
    const found = new Map();
    let band = null;
    for (const { key, number, band: opens } of all) {
      if (opens) band = key;
      else found.set(band, [found.get(band)?.[0] ?? number, number]);
    }
    return found;
  };
  const [before, after] = [ends(was), ends(lines.map((line) => ({ ...line, number: now.get(line.key) })))];
  const heads = [[old.head, head], ...was.filter(({ key, band }) => band && now.has(key)).map(({ key, number }) => [number, now.get(key)])];
  const [first, last] = [0, 1].map((end) => new Map([...heads, ...[...before].filter(([band]) => after.has(band)).map(([band, rows]) => [rows[end], after.get(band)[end]])]));
  return { rows: new Map([[old.head, head], ...was.map(({ key, number }) => [number, now.get(key) ?? null])]), columns: new Map(old.columns.map(({ column }) => [column, places.get(column) ?? null])), first, last };
}

const SHEET = String.raw`(?:('(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?`;
const CELL = String.raw`(\$?)([A-Z]{1,3})(\$?)(\d+)`;
const REFERENCE = new RegExp(String.raw`(?<![\p{L}\p{N}_.!$'\]:])${SHEET}(?:${CELL}(?::${CELL})?|(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3}))(?![\p{L}\p{N}_(.!])`, "gu");

const movedTo = (places, at) => (places.has(at) ? places.get(at) : at);

/** A range over whole stories takes in what was added to them; any other one ends at the elements it ended at. */
function rangeOf({ rows, first, last }, top, bottom) {
  if (top !== bottom && first.has(top) && (last.has(bottom) || !rows.has(bottom))) return [first.get(top), last.get(bottom) ?? bottom];
  const stay = [];
  for (const at of rows.keys()) if (at >= top && at <= bottom && rows.get(at) !== null) stay.push(at);
  return [rows.has(top) ? rows.get(stay[0]) ?? null : top, rows.has(bottom) ? rows.get(stay.at(-1)) ?? null : bottom];
}

function follow(formula, moves, here) {
  const moved = (whole, sheet, a, from, b, top, c, to, d, bottom, e, left, f, right) => {
    const name = sheet === undefined ? here : sheet.startsWith("'") ? sheet.slice(1, -1).replaceAll("''", "'") : sheet;
    const move = moves.get(name);
    if (!move) return whole;
    const column = (text) => { const at = movedTo(move.columns, numberOf(text)); return at === null ? null : letters(at); };
    const prefix = sheet === undefined ? "" : `${sheet}!`;
    const [start, end] = to ? rangeOf(move, Number(top), Number(bottom)) : [movedTo(move.rows, Number(top))];
    const parts = left ? [column(left), column(right)] : to ? [column(from), start, column(to), end] : [column(from), start];
    if (parts.includes(null)) return "#REF!";
    if (left) return `${prefix}${e}${parts[0]}:${f}${parts[1]}`;
    return `${prefix}${a}${parts[0]}${b}${parts[1]}${to ? `:${c}${parts[2]}${d}${parts[3]}` : ""}`;
  };
  return formula.split(/("(?:[^"]|"")*")/).map((part, index) => (index % 2 ? part : part.replace(REFERENCE, moved))).join("");$n5$),
      ('model-lists', 'scripts/kept-sheets.js', $o6$  const moved = { row: new Map([[5, 9]]), column: new Map([[4, 5]]) };
  return follow('IF(D5>2,$D$5*A1,"D5")&SUM(D:D)&Rooms!D5', moved);$o6$, $n6$  const move = { rows: new Map([[5, 9], [6, null], [7, 10]]), columns: new Map([[4, 5]]), first: new Map([[5, 9]]), last: new Map([[7, 12]]) };
  return follow('IF(D5>2,$D$5*A1,"D5")&SUM(D:D)&SUM(D5:D7)&D6&Rooms!D5:D7', new Map([["Doors", move]]), "Doors");$n6$),
      ('model-lists', 'scripts/model-lists.js', $o7$import { isFilled, keep, letters, markOf, openEarlier, plain } from "/workspace/skills/model-lists/scripts/kept-sheets.js";$o7$, $n7$import { commentOf, followOn, isFilled, keep, keepMarks, letters, markOf, moveOf, openEarlier, plain } from "/workspace/skills/model-lists/scripts/kept-sheets.js";$n7$),
      ('model-lists', 'scripts/model-lists.js', $o8$const SUMMED = ["area", "windowArea", "doors", "windows"];$o8$, $n8$const SUMMED = ["area"];$n8$),
      ('model-lists', 'scripts/model-lists.js', $o9$ * columns    by list: a field, or { title, field }, { title, property } with a property key, or { title } alone for people to fill in
 * language   "en" or "de"; `words` replaces single words
 */
export async function modelLists({ read, project, file, before, lists = ["doors", "windows", "rooms"], columns = {}, language = "en", words = {} }) {
  const said = { ...WORDS[language], ...words, kinds: { ...WORDS[language].kinds, ...words.kinds } };
  const chosen = Object.fromEntries(lists.map((name) => [name, (columns[name] ?? COLUMNS[name]).map((one) => columnOf(name, one, said))]));
  const properties = Object.fromEntries(lists.map((name) => [TYPES[name], chosen[name].flatMap(({ property }) => property ?? [])]));
  const model = await readModel(read, { properties });
  const earlier = before ? await openEarlier(await readFile(before)) : null;$o9$, $n9$ * columns    by list: a field, or { title, field }, { title, property } with a property key, or { title } alone for people to fill in; left out in a refresh, the workbook keeps its own
 * language   "en" or "de", in a refresh that of the workbook; `words` replaces single words
 */
export async function modelLists({ read, project, file, before, lists = ["doors", "windows", "rooms"], columns = {}, language: asked = "en", words = {} }) {
  const earlier = before ? await openEarlier(await readFile(before)) : null;
  const language = languageOf(earlier) ?? asked;
  const said = { ...WORDS[language], ...words, kinds: { ...WORDS[language].kinds, ...words.kinds } };
  const chosen = Object.fromEntries(lists.map((name) => [name, (columns[name] ?? columnsOf(earlier?.tables.get(name)) ?? COLUMNS[name]).map((one) => columnOf(name, one, said))]));
  const properties = Object.fromEntries(lists.map((name) => [TYPES[name], chosen[name].flatMap(({ property }) => property ?? [])]));
  const model = await readModel(read, { properties });$n9$),
      ('model-lists', 'scripts/model-lists.js', $o10$    unreadable: model.unreadable,
  };
}$o10$, $n10$    unreadable: model.unreadable,
  };
}

const languageOf = (earlier) => {
  const size = earlier?.tables.get("counts")?.columns.find(({ field }) => field === "size")?.title;
  return Object.keys(WORDS).find((one) => WORDS[one].size === size);
};

const columnsOf = (old) => old?.columns.map(({ title, field }) => (field?.startsWith("property:") ? { title, property: field.slice("property:".length) } : field ? { title, field } : { title }));$n10$),
      ('model-lists', 'scripts/model-lists.js', $o11$    return { key, label: texts.filter(Boolean).join(" ") || "?", notes: notes.join("; ") || null };$o11$, $n11$    const comments = [...cells.values()].map(commentOf).filter(Boolean);
    return { key, label: texts.filter(Boolean).join(" ") || "?", notes: [...notes, ...comments].join("; ") || null };$n11$),
      ('model-lists', 'scripts/model-lists.js', $o12$  for (const table of all.length ? [...tables, goneTable] : tables) writeTable(workbook, table, earlier?.tables.get(table.id), head);$o12$, $n12$  const placed = (all.length ? [...tables, goneTable] : tables).map((table) => placedOver(table, earlier?.tables.get(table.id), design.language));
  const moves = new Map(placed.flatMap(({ name, moved }) => (moved ? [[name, moved]] : [])));
  for (const one of placed) writeTable(workbook, one, moves, head);
  for (const sheet of earlier?.workbook.worksheets ?? []) if (!placed.some(({ name }) => name === sheet.name)) followOn(sheet, moves);
  workbook.calcProperties.fullCalcOnLoad = true;$n12$),
      ('model-lists', 'scripts/model-lists.js', $o13$function writeTable(workbook, table, old, { styles, language, note }) {
  const own = (old?.own ?? []).filter(({ title }) => !table.columns.some((one) => one.own && one.title === title));
  const columns = [...table.columns, ...own.map(({ title }) => ({ title, own: true }))];
  const name = old?.sheet.name ?? table.title;$o13$, $n13$/** Where everything of a table will stand, known for all sheets before the first is written: formulas point from one to another. */
function placedOver(table, old, language) {
  const own = (old?.own ?? []).filter(({ title }) => !table.columns.some((one) => one.own && one.title === title));
  const columns = [...table.columns, ...own.map(({ title }) => ({ title, own: true }))];
  const lines = table.sections.flatMap(({ key, title, rows }) => [...(title ? [{ key: `band:${key}`, band: true, title, count: rows.length }] : []), ...rows]);
  if (table.total && table.sections.length > 1) lines.push({ key: "band:total", band: true, title: table.total, count: null });
  const top = language?.logo?.edge === "top" ? 1 : 0;
  const head = top + 4;
  const places = new Map((old?.columns ?? []).map((one) => [one.column, columns.findIndex(({ own, field, title }) => (one.field ? field === one.field : own && title === one.title)) + 1]).filter(([, at]) => at));
  return { table, old, columns, lines, top, head, name: old?.sheet.name ?? table.title, moved: old && moveOf(old, lines, head, places) };
}

function writeTable(workbook, { table, old, columns, lines, top, head, name }, moves, { styles, language, note }) {$n13$),
      ('model-lists', 'scripts/model-lists.js', $o14$  const keyColumn = columns.length + 1;
  const lines = table.sections.flatMap(({ key, title, rows }) => [...(title ? [{ band: key, title, count: rows.length }] : []), ...rows]);
  if (table.total && table.sections.length > 1) lines.push({ band: "total", title: table.total, count: null });$o14$, $n14$  const keyColumn = columns.length + 1;$n14$),
      ('model-lists', 'scripts/model-lists.js', $o15$  const top = language?.logo?.edge === "top" ? logo(sheet, workbook, language, 1, columns.length) : 0;$o15$, $n15$  if (top) logo(sheet, workbook, language, 1, columns.length);$n15$),
      ('model-lists', 'scripts/model-lists.js', $o16$  place(sheet.getCell(top + 2, 1), styles.note);
  const head = top + 4;$o16$, $n16$  place(sheet.getCell(top + 2, 1), styles.note);$n16$),
      ('model-lists', 'scripts/model-lists.js', $o17$  const moved = movedBetween(old, columns, lines, head);
  lines.forEach((line, index) => {
    const row = head + 1 + index;
    sheet.getCell(row, keyColumn).value = line.values ? line.key : `band:${line.band}`;
    if (line.values) columns.forEach((column, at) => writeCell(sheet.getCell(row, at + 1), column, line, old, styles, moved));
    else writeBand(sheet, row, line, columns, lines, head, { old, styles, moved });$o17$, $n17$  lines.forEach((line, index) => {
    const row = head + 1 + index;
    sheet.getCell(row, keyColumn).value = line.key;
    if (line.values) columns.forEach((column, at) => writeCell(sheet.getCell(row, at + 1), column, line, old, styles, moves));
    else writeBand(sheet, row, line, columns, lines, head, { old, styles, moves });$n17$),
      ('model-lists', 'scripts/model-lists.js', $o18$function movedBetween(old, columns, lines, head) {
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
  const [from, to] = band === "total" ? [head + 1, row - 1] : [row + 1, row + count];$o18$, $n18$function writeCell(cell, { own, title, field, numFmt }, { key, values }, old, styles, moves) {
  const before = old?.rows.get(key)?.cells;
  const value = own ? null : rounded(values[field]);
  place(cell, typeof value === "number" ? styles.number : styles.cell, typeof value === "number" ? numFmt : undefined);
  if (own) return keep(before?.get(`own:${title}`), cell, moves, cell.worksheet.name);
  cell.value = value;
  keepMarks(before?.get(field), cell);
}

function writeBand(sheet, row, { key, title, count }, columns, lines, head, { old, styles, moves }) {
  const [from, to] = key === "band:total" ? [head + 1, row - 1] : [row + 1, row + count];$n18$),
      ('model-lists', 'scripts/model-lists.js', $o19$    if (own) keep(old?.rows.get(`band:${band}`)?.cells.get(`own:${column}`), cell, moved);$o19$, $n19$    if (own) keep(old?.rows.get(key)?.cells.get(`own:${column}`), cell, moves, sheet.name);$n19$),
      ('office-rooms', 'scripts/room.js', $o20$    { command: "elements_create_walls", params: { wallsData: sides.map(({ favorite, beg, end }) => ({ favoriteName: favorite, begCoordinate: xy(beg), endCoordinate: xy(end), floorIndex: story, zCoordinate: 0, height, referenceLineLocation: "Inside", flipped: true })) } },$o20$, $n20$    { command: "elements_create_walls", params: { wallsData: sides.map(({ favorite, beg, end }) => ({ favoriteName: favorite, begCoordinate: xy(beg), endCoordinate: xy(end), floorIndex: story, zCoordinate: 0, height, referenceLineLocation: "Inside", offset: 0, flipped: true })) } },$n20$)
    ) AS "edit" ("skill", "path", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = edit."path"
        AND "skill_id" = ANY(seeded)
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    IF edit."path" = 'SKILL.md' THEN
      WITH "changed" AS (
        UPDATE "platform_skills"
        SET "body" = replace("body", edit."old", edit."new")
        WHERE "id" = ANY(seeded) AND "name" = edit."skill" AND strpos("body", edit."old") > 0
        RETURNING "id"
      )
      SELECT array_agg("id") INTO found FROM "changed";
      edited := edited || coalesce(found, '{}');
    END IF;
  END LOOP;

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = ANY(edited);

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = "platform_skills"."id"
  )
  WHERE "id" = ANY(edited);

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = ANY(edited);
END
$$;

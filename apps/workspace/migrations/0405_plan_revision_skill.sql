-- 0405: the platform skill plan-revision lays the approved plan of a story over the
-- one of today and draws what changed for the authority, as PDF and DXF.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- plan-revision: 11 files, revision 0aaf71fe5a10f2e1207eaf9fc60d64dccf57d0f3141c67339848e793b72d7e7f
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'plan-revision',
  $s_0f9c9d76$Planwechsel, drawing changes to an approved plan for the authority, or two states of a floor plan side by side? Compares them and draws unchanged grey, removed yellow, new red, with a numbered list, as PDF and DXF.$s_0f9c9d76$,
  $s_e94e71c8$# Drawing what changed since the permit

An authority that approved a plan wants to see what is different now. Offices trace that by hand, and what they miss comes back. Here both states are laid over each other, every difference gets a number, and what is unsure is asked. The project file is only read.

## What to compare

The approved state is the plan with the permit, never the building as it once stood. Take the version that was approved, and say which one you took: a later upload of the same plan is not it. Read one story at a time.

| What there is | How it gets here |
|---|---|
| DXF of both states | The best case: layers say what is a wall, a door, a stamp |
| DWG | Cannot be read. Ask for the DXF: in Archicad File > Save as > DXF, in AutoCAD `SAVEAS`. Both hold the same drawing |
| PDF plotted from CAD | Works, but a PDF names no doors and windows: look at the sheet and give those changes a better word in `titles`. A scan has no lines and is refused |
| The model open in Archicad | `readOpenModel`, for the state of today. Walls, columns, doors, windows and stamps only, cut one metre above the floor |
| Two filed versions of a model | The viewer saves each as DXF: open the version, "Grundriss als DXF speichern". Through the door, `readFiledModel` takes the parts that `bim-model-shape-get` answers |

A model against a DXF from the office shows a change at every line one of them draws and the other does not. Compare like with like.

## Look first

```js
import { planRevision } from "/workspace/skills/plan-revision/scripts/plan-revision.js"
export default () => planRevision({
  before: { file: "/workspace/in/EG bewilligt.dxf", twin: "/workspace/in/EG bewilligt.pdf", label: "Bescheid 04.03.2026" },
  after: { file: "/workspace/in/EG aktuell.dxf", label: "18.12.2026" },
})
```

With the open model, `after` is `{ plan: await readOpenModel(read, { story: 0 }) }` from [`scripts/read-model.js`](scripts/read-model.js), with `read` as in the skill `model-stamps`.

- **`layers`** says what each layer was taken for. A layer of walls that reads `other` hides its walls: name it in `roles` and run again. So do `withoutWalls` and `wallsFromOutlines` in `notes`, the second when no wall is filled.
- **`laid`** says how much of the walls agree and how far the approved plan was moved. Under 0.7, look at both plans before you go on.
- **`notes`** holds what was not compared: things in the file no one could read, hidden layers, a guessed unit. `wallsOnAnotherLayer` are walls that stand where they stood on a layer they were not on before: ask whether they are built of something else now, since the sheet shows them unchanged. Pass on what matters to the person.
- A title block in a PDF is compared like the rest. Leave it out with `leaveOut`.

## What to ask

`unsure` are the numbers to settle, each on a question of its own with both answers and "leave it marked":

- The PDF and the CAD file of the same plan give different figures: which one holds?
- Something moved by less than two centimetres: a change, or only drawn again?

Hand the answers back in `settled` by `key`. Left open, the place keeps its question mark on the sheet. Never settle one yourself.

## Draw

Add `title`, `scale` and `write: "/workspace/Planwechsel EG"`. That gives `Planwechsel EG.pdf`, the sheet with its legend and the list behind it, and `Planwechsel EG.dxf`, in the unit and at the place of today's plan. Look at the sheet before you show it. Then show both; they are filed when the person says so. Archicad and AutoCAD open the DXF and save it as DWG.

- Old values of a stamp stand struck through on yellow with the new one in red beside them. `strike: false` leaves the line out.
- Dimensions are drawn for new parts only. Heights and build-ups stay grey unless they changed.
- `layers` takes the layer names and pens of the office for the DXF.

## Which colours

Grey, yellow and red is the convention of most offices and the default here, not a rule that holds everywhere. Some building authorities want new parts in the colour of their material, such as brick red, concrete green and timber brown, and some want the old plan crossed out in yellow with the new one beside it once much has changed. Look up the plan rules for where the project stands, say which convention the sheet follows, and let the person confirm it for their authority. `colours` paints new walls by the layer they are on and adds them to the legend.

Sections and elevations work the same way from DXF or PDF when both states are drawn at the same place.$s_e94e71c8$,
  $s_48c94f2f${"title":"Drawing what changed since the permit"}$s_48c94f2f$::jsonb,
  true, 'always', '0aaf71fe5a10f2e1207eaf9fc60d64dccf57d0f3141c67339848e793b72d7e7f', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_0289e508$---
name: plan-revision
description: Planwechsel, drawing changes to an approved plan for the authority, or two states of a floor plan side by side? Compares them and draws unchanged grey, removed yellow, new red, with a numbered list, as PDF and DXF.
metadata:
  title: Drawing what changed since the permit
---

# Drawing what changed since the permit

An authority that approved a plan wants to see what is different now. Offices trace that by hand, and what they miss comes back. Here both states are laid over each other, every difference gets a number, and what is unsure is asked. The project file is only read.

## What to compare

The approved state is the plan with the permit, never the building as it once stood. Take the version that was approved, and say which one you took: a later upload of the same plan is not it. Read one story at a time.

| What there is | How it gets here |
|---|---|
| DXF of both states | The best case: layers say what is a wall, a door, a stamp |
| DWG | Cannot be read. Ask for the DXF: in Archicad File > Save as > DXF, in AutoCAD `SAVEAS`. Both hold the same drawing |
| PDF plotted from CAD | Works, but a PDF names no doors and windows: look at the sheet and give those changes a better word in `titles`. A scan has no lines and is refused |
| The model open in Archicad | `readOpenModel`, for the state of today. Walls, columns, doors, windows and stamps only, cut one metre above the floor |
| Two filed versions of a model | The viewer saves each as DXF: open the version, "Grundriss als DXF speichern". Through the door, `readFiledModel` takes the parts that `bim-model-shape-get` answers |

A model against a DXF from the office shows a change at every line one of them draws and the other does not. Compare like with like.

## Look first

```js
import { planRevision } from "/workspace/skills/plan-revision/scripts/plan-revision.js"
export default () => planRevision({
  before: { file: "/workspace/in/EG bewilligt.dxf", twin: "/workspace/in/EG bewilligt.pdf", label: "Bescheid 04.03.2026" },
  after: { file: "/workspace/in/EG aktuell.dxf", label: "18.12.2026" },
})
```

With the open model, `after` is `{ plan: await readOpenModel(read, { story: 0 }) }` from [`scripts/read-model.js`](scripts/read-model.js), with `read` as in the skill `model-stamps`.

- **`layers`** says what each layer was taken for. A layer of walls that reads `other` hides its walls: name it in `roles` and run again. So do `withoutWalls` and `wallsFromOutlines` in `notes`, the second when no wall is filled.
- **`laid`** says how much of the walls agree and how far the approved plan was moved. Under 0.7, look at both plans before you go on.
- **`notes`** holds what was not compared: things in the file no one could read, hidden layers, a guessed unit. `wallsOnAnotherLayer` are walls that stand where they stood on a layer they were not on before: ask whether they are built of something else now, since the sheet shows them unchanged. Pass on what matters to the person.
- A title block in a PDF is compared like the rest. Leave it out with `leaveOut`.

## What to ask

`unsure` are the numbers to settle, each on a question of its own with both answers and "leave it marked":

- The PDF and the CAD file of the same plan give different figures: which one holds?
- Something moved by less than two centimetres: a change, or only drawn again?

Hand the answers back in `settled` by `key`. Left open, the place keeps its question mark on the sheet. Never settle one yourself.

## Draw

Add `title`, `scale` and `write: "/workspace/Planwechsel EG"`. That gives `Planwechsel EG.pdf`, the sheet with its legend and the list behind it, and `Planwechsel EG.dxf`, in the unit and at the place of today's plan. Look at the sheet before you show it. Then show both; they are filed when the person says so. Archicad and AutoCAD open the DXF and save it as DWG.

- Old values of a stamp stand struck through on yellow with the new one in red beside them. `strike: false` leaves the line out.
- Dimensions are drawn for new parts only. Heights and build-ups stay grey unless they changed.
- `layers` takes the layer names and pens of the office for the DXF.

## Which colours

Grey, yellow and red is the convention of most offices and the default here, not a rule that holds everywhere. Some building authorities want new parts in the colour of their material, such as brick red, concrete green and timber brown, and some want the old plan crossed out in yellow with the new one beside it once much has changed. Look up the plan rules for where the project stands, say which convention the sheet follows, and let the person confirm it for their authority. `colours` paints new walls by the layer they are on and adds them to the legend.

Sections and elevations work the same way from DXF or PDF when both states are drawn at the same place.
$f_0289e508$, 'UTF8'), 4866, '0289e508145e7a7cb3fb78319b57e23f8dd6fe4df6645a17571e15491b030c07', true),
  ('scripts/compare.js', convert_to($f_82c8d7d4$import { TOLERANCE, along, bandLength, bandsBetween, boxOf, cross, distance, dot, grouped, holds, lineIndex, minus, netArea, overlaid, sidesOf, thicknessOf, uncovered, wayOf } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { readDxf } from "/workspace/skills/plan-revision/scripts/read-dxf.js";
import { sampleDxf } from "/workspace/skills/plan-revision/scripts/sample-plans.js";

const ROLES = [
  ["sheet", /rahmen|plankopf|schriftkopf|schriftfeld|title.?block|legende|legend\b|blatt/i],
  ["level", /h(ö|oe)hen?kot|h(ö|oe)hen?(lage|punkt)|niveau|kote|\blevel.?(mark|dim)/i],
  ["dimension", /bema(ß|ss)|ma(ß|ss)(kett|lini|zahl)|^ma(ß|ss)e?$|\bdim|dimension/i],
  ["tag", /aufbau(t|$|[^a-z])|aufbautenfahne|fahne|build.?up|composite.?label/i],
  ["grid", /achse|raster|\bgrid|\baxis|\baxes/i],
  ["door", /t(ü|ue)r|door/i],
  ["window", /fenster|window|glaz/i],
  ["room", /raum|zone|room|space|stempel/i],
  ["wall", /wand|w(ä|ae)nd|mauer|wall|st(ü|ue)tze|s(ä|ae)ule|pfeiler|column/i],
  ["furniture", /m(ö|oe)bel|einricht|furni|sanit(ä|ae)r|sanitary|ausstattung/i],
  ["stair", /treppe|stiege|stair|rampe|ramp/i],
];
export const ROLE_NAMES = [...ROLES.map(([role]) => role), "other", "ignore"];
const LEVEL_TEXT = /^(±|\+\/-|[+\-−])\s?\d+[.,]\d{2,3}$/;
const SMALL = 0.02;
const SMALLEST_WALL = 0.02;
const BESIDE_LINE = 0.006;
const TOUCHING = 0.3;
const KINDS = ["wall", "door", "window", "stair", "furniture", "tag", "level", "room", "grid", "dimension", "other"];
const DRAWN_ALIKE = ["wall", "room", "level", "dimension", "sheet", "ignore"];
const BESIDE_OPENING = 0.45;
const BAND = [0.03, 0.42];
const SAME_WALL = 0.95;
const SAME_SPOT = 0.35;
const STAMP_REACH = 4;
const AT_NEW_PART = 0.03;
const ALIGNED = 0.35;
const SHIFT_STEP = 0.01;

export const roleOf = (layer, roles = {}) => roles[layer] ?? ROLES.find(([, pattern]) => pattern.test(layer))?.[0] ?? "other";

/** Which layers a plan has and what each is taken for, with how much is drawn on it. */
export const layersOf = ({ layers }, roles) => [...layers].map(([layer, drawn]) => ({ layer, drawn, role: roleOf(layer, roles) })).sort((a, b) => b.drawn - a.drawn);

/**
 * Lays the approved plan over the one of today, both as readDxf answers them. Everything answered lies where the plan of today lies.
 * roles       { "<layer>": role } where the name of a layer does not say it; roles are ROLE_NAMES
 * tolerance   how far apart two lines of one wall may lie, in metres
 * shift       [x, y] in metres that brings the approved plan onto the one of today, when it is not found by itself
 * leaveOut    boxes [x1, y1, x2, y2] in metres on today's plan that are not compared, such as a title block in a PDF
 */
export function compare(before, after, { roles = {}, tolerance = TOLERANCE, shift, leaveOut = [] } = {}) {
  const onlyOneLayered = (before.layers.size === 0) !== (after.layers.size === 0);
  const [was, is] = [sorted(before, roles, onlyOneLayered), sorted(after, roles, onlyOneLayered)];
  const laid = laidOver(was, is, shift, tolerance);
  moved(was, laid.shift);
  for (const plan of [was, is]) withoutBoxes(plan, leaveOut);

  const fills = overlaid(was.walls, is.walls, tolerance);
  const gone = uncovered(was.lines, is.lines, tolerance);
  const added = uncovered(is.lines, was.lines, tolerance);
  const texts = textChanges(was.texts, is.texts);
  const [inKept, inToday] = [within(fills.kept), within([...fills.kept, ...fills.new])];
  gone.free = gone.free.filter((line) => !(line.role === "wall" && inToday(line)));
  const seams = new Set(added.free.filter((line) => line.role === "wall" && inKept(line)));
  added.covered.push(...seams);
  added.free = added.free.filter((line) => !seams.has(line));
  const drawn = {
    kept: { fills: fills.kept, lines: added.covered, texts: texts.kept },
    gone: { fills: fills.gone, lines: gone.free, texts: texts.gone },
    new: { fills: fills.new, lines: added.free, texts: texts.new },
  };
  const dimensions = newDimensions(was, is, drawn, tolerance);
  return {
    kept: drawn.kept, dimensions: dimensions.drawn, changes: changesOf(drawn, is, was), laid, wallsOfToday: is.wallsByLayer,
    nearest: nearestIn(is),
    notes: {
      ...(onlyOneLayered ? { layersOnlyIn: before.layers.size ? "before" : "after" } : {}),
      wallsFromOutlines: { before: was.outlined, after: is.outlined },
      withoutWalls: { before: !was.walls.length, after: !is.walls.length },
      wallsOnAnotherLayer: onlyOneLayered || was.outlined || is.outlined ? [] : relayered(was, is, fills.kept, tolerance),
      otherFills: { before: was.otherFills, after: is.otherFills },
      unread: { before: before.unread, after: after.unread },
      hiddenLayers: { before: before.hidden, after: after.hidden },
      dimensionsLeftOut: dimensions.leftOut,
      unitGuessed: { before: before.guessed, after: after.guessed },
      ...(before.left || after.left ? { notDrawnFromModel: { before: before.left ?? {}, after: after.left ?? {} } } : {}),
    },
  };
}

/** Walls that stand where they stood but on another layer now: rebuilt in another material, or only filed elsewhere. */
function relayered(was, is, kept, tolerance) {
  const on = ({ wallsByLayer }, layer) => wallsByLayer.filter((one) => one.layer === layer).map(({ loops }) => loops);
  const areaOf = (list) => list.reduce((sum, loops) => sum + netArea(loops), 0);
  return [...new Set(is.wallsByLayer.map(({ layer }) => layer))].flatMap((layer) => {
    const stood = overlaid(on(is, layer), kept, tolerance).kept;
    const area = areaOf(overlaid(stood, on(was, layer), tolerance).gone);
    return area > SMALLEST_WALL ? [{ layer, area: round(area) }] : [];
  });
}

/** Whether a line runs inside the walls, not along their edge: the seam between two pieces of one wall. */
function within(areas) {
  const isIn = holds(areas);
  return ({ a, b }) => { const [middle, way] = [[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], wayOf(a, b)]; return [BESIDE_LINE, -BESIDE_LINE].every((reach) => isIn(along(middle, [-way[1], way[0]], reach))); };
}

/** With `alike` the plan is laid against one without layers, so only what can be told there too keeps its role. */
function sorted(plan, roles, alike) {
  const known = new Map();
  const role = (layer) => {
    if (!known.has(layer)) { const own = roleOf(layer, roles); known.set(layer, alike && !DRAWN_ALIKE.includes(own) ? "other" : own); }
    return known.get(layer);
  };
  const unlayered = plan.layers.size === 0;
  const parts = { lines: [], walls: [], wallsByLayer: [], texts: [], dimensionLines: [], dimensionTexts: [], dimensions: [], outlined: false, otherFills: 0 };
  for (const line of plan.lines) {
    const own = role(line.layer);
    if (own === "sheet" || own === "ignore") continue;
    if (own === "dimension") parts.dimensionLines.push({ ...line });
    else parts.lines.push({ ...line, role: own, origin: parts.lines.length });
  }
  for (const text of plan.texts) {
    const own = role(text.layer);
    if (own === "sheet" || own === "ignore") continue;
    if (own === "dimension" && !LEVEL_TEXT.test(text.text)) parts.dimensionTexts.push({ ...text });
    else parts.texts.push({ ...text, role: own });
  }
  for (const one of plan.dimensions) if (!["sheet", "ignore"].includes(role(one.layer))) parts.dimensions.push({ ...one, lines: one.lines.map((line) => ({ ...line })), texts: one.texts.map((text) => ({ ...text })), measured: one.measured });
  for (const { loops, layer } of plan.fills) {
    if (unlayered || role(layer) === "wall") { parts.walls.push(loops); parts.wallsByLayer.push({ loops, layer }); }
    else if (!["sheet", "ignore"].includes(role(layer))) {
      parts.otherFills += 1;
      for (const loop of loops) for (const [a, b] of sidesOf(loop)) if (role(layer) !== "dimension") parts.lines.push({ a, b, layer, group: null, role: role(layer), origin: parts.lines.length });
    }
  }
  if (!parts.walls.length) {
    parts.walls = bandsBetween(parts.lines.filter((line) => line.role === "wall"), ...BAND);
    parts.outlined = parts.walls.length > 0;
  }
  return parts;
}

function moved(plan, [dx, dy]) {
  if (!dx && !dy) return;
  const point = ([x, y]) => [x + dx, y + dy];
  const lines = (list) => { for (const one of list) { one.a = point(one.a); one.b = point(one.b); } };
  const texts = (list) => { for (const one of list) one.at = point(one.at); };
  lines(plan.lines); lines(plan.dimensionLines); texts(plan.texts); texts(plan.dimensionTexts);
  for (const one of plan.dimensions) { lines(one.lines); texts(one.texts); one.measured = one.measured.map(point); }
  const area = (loops) => loops.map((loop) => loop.map(point));
  plan.walls = plan.walls.map(area);
  for (const one of plan.wallsByLayer) one.loops = area(one.loops);
}

function withoutBoxes(plan, boxes) {
  if (!boxes.length) return;
  const out = ([x, y]) => boxes.some(([x1, y1, x2, y2]) => x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2));
  for (const key of ["lines", "dimensionLines"]) plan[key] = plan[key].filter(({ a, b }) => !(out(a) && out(b)));
  for (const key of ["texts", "dimensionTexts"]) plan[key] = plan[key].filter((text) => !out(text.at));
  plan.dimensions = plan.dimensions.filter(({ lines }) => !lines.every(({ a, b }) => out(a) && out(b)));
  plan.walls = plan.walls.filter(([outline]) => !outline.every(out));
}

const lengths = (lines) => lines.reduce((sum, { a, b }) => sum + distance(a, b), 0);

/** Two exports of one story may count from different origins. The shift most long lines agree on is the right one. */
function laidOver(was, is, given, tolerance) {
  const [old, now] = [was, is].map(({ lines }) => { const walls = lines.filter(({ role }) => role === "wall"); return walls.length > 20 ? walls : lines; });
  const total = Math.min(lengths(old), lengths(now));
  const shareAt = ([dx, dy]) => {
    const shifted = old.map(({ a, b }) => ({ a: [a[0] + dx, a[1] + dy], b: [b[0] + dx, b[1] + dy] }));
    return total ? Math.min(1, lengths(uncovered(shifted, now, tolerance).covered) / total) : 0;
  };
  if (given) return { shift: given, share: shareAt(given), given: true };
  const still = shareAt([0, 0]);
  if (still >= 0.8) return { shift: [0, 0], share: still };
  const found = votedShift(old, now);
  const share = found ? shareAt(found) : 0;
  const best = share > still + 0.05 ? { shift: found, share } : { shift: [0, 0], share: still };
  if (best.share < ALIGNED) throw new Error(`The two plans do not lie on each other: ${Math.round(best.share * 100)} % of the walls agree. Is it the same story, unturned and in the same scale? If the plan was redrawn from the ground up, name with \`shift\` how far the approved one has to move, in metres.`);
  return best;
}

function votedShift(old, now) {
  const longest = (lines) => [...lines].sort((one, other) => distance(other.a, other.b) - distance(one.a, one.b)).slice(0, 220);
  const votes = new Map();
  const ends = ({ a, b }) => (a[0] < b[0] - 1e-6 || (Math.abs(a[0] - b[0]) <= 1e-6 && a[1] < b[1]) ? [a, b] : [b, a]);
  for (const one of longest(old).map(ends)) for (const other of longest(now).map(ends)) {
    const [way, facing] = [minus(one[1], one[0]), minus(other[1], other[0])];
    if (distance(way, facing) > 0.02) continue;
    const shift = minus(other[0], one[0]);
    for (const x of [0, 1]) for (const y of [0, 1]) {
      const key = `${Math.floor(shift[0] / SHIFT_STEP) + x},${Math.floor(shift[1] / SHIFT_STEP) + y}`;
      const held = votes.get(key) ?? { weight: 0, shifts: [] };
      held.weight += Math.hypot(...way);
      held.shifts.push(shift);
      votes.set(key, held);
    }
  }
  const best = [...votes.values()].sort((one, other) => other.weight - one.weight)[0];
  if (!best) return null;
  const middle = (axis) => { const values = best.shifts.map((shift) => shift[axis]).sort((one, other) => one - other); return values[Math.floor(values.length / 2)]; };
  return [middle(0), middle(1)];
}

const NUMBER = /^[^\d]*?([+\-−±]?\d{1,3}(?:\.\d{3})+(?:,\d+)?|[+\-−±]?\d+(?:[.,]\d+)?)\s*(m²|m2|qm|m³|m3|m|cm|mm|%)?$/i;
const UNITS = { m2: "m²", qm: "m²", m3: "m³" };

/** What a line of a stamp says, however it is typed: 27,6 m² and 27.60 m2 are the same. */
export function meaning(text) {
  const plain = text.replace(/\s+/g, " ").trim();
  const [, digits, unit = ""] = NUMBER.exec(plain) ?? [];
  if (!digits || !(unit || /[:=]|,\d/.test(plain))) return { kind: digits && !/\p{L}{3}/u.test(plain) ? "number" : "word", value: plain.toLowerCase() };
  const label = plain.slice(0, plain.indexOf(digits)).replace(/[\s:=]+$/, "").toLowerCase();
  const amount = Number.parseFloat((/,/.test(digits) || /\.\d{3}\./.test(digits) ? digits.replace(/\./g, "").replace(",", ".") : digits).replace("−", "-").replace("±", ""));
  const measure = UNITS[unit.toLowerCase()] ?? unit.toLowerCase();
  return { kind: `${label}|${measure}`, value: `${label}|${amount}|${measure}` };
}

const LETTERS = [[/[WM@]/, 1.25], [/\p{Lu}/u, 0.98], [/[ijltf.,:;|'()/ ]/, 0.4]];
/** About how wide a text stands, by the letters of a usual sans serif. */
export const widthOf = ({ text, height }) => height * [...text].reduce((sum, letter) => sum + (LETTERS.find(([pattern]) => pattern.test(letter))?.[1] ?? 0.76), 0);
export const middleOfText = (text) => {
  const [across, up] = [(0.5 - text.anchor[0]) * widthOf(text), (0.5 - text.anchor[1]) * text.height];
  return [text.at[0] + across * Math.cos(text.angle) - up * Math.sin(text.angle), text.at[1] + across * Math.sin(text.angle) + up * Math.cos(text.angle)];
};

function stampsOf(texts) {
  const stamps = [];
  const byGroup = new Map();
  const loose = [];
  for (const text of texts) {
    const one = { ...text, middle: middleOfText(text), ...meaning(text.text) };
    if (text.group === null) loose.push(one);
    else byGroup.set(text.group, [...(byGroup.get(text.group) ?? []), one]);
  }
  loose.sort((a, b) => b.middle[1] - a.middle[1] || a.middle[0] - b.middle[0]);
  const waiting = new Set(loose);
  for (const first of loose) {
    if (!waiting.delete(first)) continue;
    const rows = [first];
    for (const row of rows) for (const other of waiting) {
      const apart = minus(other.middle, row.middle);
      const [across, down] = [dot(apart, [Math.cos(row.angle), Math.sin(row.angle)]), cross([Math.cos(row.angle), Math.sin(row.angle)], apart)];
      const height = Math.max(row.height, other.height);
      if (Math.abs(other.angle - row.angle) < 0.02 && other.role === row.role && Math.abs(down) <= 2.4 * height && Math.abs(across) <= Math.max((widthOf(row) + widthOf(other)) / 2 + (Math.abs(down) < 0.5 * height ? height : 0), height) && !LEVEL_TEXT.test(other.text) && !LEVEL_TEXT.test(row.text)) { rows.push(other); waiting.delete(other); }
    }
    stamps.push(rows);
  }
  return [...stamps, ...byGroup.values()].map((rows) => {
    const ordered = [...rows].sort((a, b) => b.middle[1] - a.middle[1] || a.middle[0] - b.middle[0]);
    return { rows: ordered, at: [0, 1].map((axis) => rows.reduce((sum, { middle }) => sum + middle[axis], 0) / rows.length), named: rows.filter(({ kind }) => kind === "word" || kind === "number").map(({ value }) => value) };
  });
}

/** Stamps are compared line by line: what stayed, the old value and the new one beside it. */
function textChanges(before, after) {
  const [old, now] = [stampsOf(before), stampsOf(after)];
  const found = { kept: [], gone: [], new: [], pairs: [] };
  const pairs = [];
  const shared = (one, other) => { const left = [...other.rows.map(({ value }) => value)]; return one.rows.filter(({ value }) => { const at = left.indexOf(value); if (at >= 0) left.splice(at, 1); return at >= 0; }).length; };
  for (const one of old) for (const other of now) {
    const apart = distance(one.at, other.at);
    const same = shared(one, other);
    const name = one.named.some((value) => other.named.includes(value));
    if (apart > STAMP_REACH && !(name && same === one.rows.length && same === other.rows.length)) continue;
    if (!name && !(apart <= SAME_SPOT)) continue;
    pairs.push({ one, other, score: (name ? 100 : 0) + (10 * same) / Math.max(one.rows.length, other.rows.length) - apart });
  }
  const [taken, given] = [new Set(), new Set()];
  for (const { one, other } of pairs.sort((a, b) => b.score - a.score)) {
    if (taken.has(one) || given.has(other)) continue;
    taken.add(one); given.add(other);
    const left = [...other.rows];
    const changed = one.rows.filter((row) => { const at = left.findIndex(({ value }) => value === row.value); if (at >= 0) found.kept.push(...left.splice(at, 1)); return at < 0; });
    if (!changed.length && !left.length) continue;
    const renamed = one.named.length > 0 && !one.named.some((value) => other.named.includes(value));
    if (renamed) { found.kept = found.kept.filter((row) => !other.rows.includes(row)); found.gone.push(...one.rows); found.new.push(...other.rows.map((row) => ({ ...row, beside: one.rows }))); }
    else {
      found.gone.push(...changed);
      found.new.push(...left.map((row) => ({ ...row, beside: [...changed, ...other.rows.filter((held) => held !== row && !left.includes(held))] })));
    }
    found.pairs.push({ before: renamed ? one.rows : changed, after: renamed ? other.rows : left, name: other.named.length ? nameOf(other.rows) : null });
  }
  for (const one of old) if (!taken.has(one)) { found.gone.push(...one.rows); found.pairs.push({ before: one.rows, after: [], name: null }); }
  for (const other of now) if (!given.has(other)) { found.new.push(...other.rows); found.pairs.push({ before: [], after: other.rows, name: null }); }
  const pairOf = new Map(found.pairs.flatMap((pair) => [...pair.before, ...pair.after].map((row) => [row, pair])));
  for (const list of [found.gone, found.new]) for (const row of list) row.pair = pairOf.get(row) ?? found.pairs.find(({ after }) => after.some(({ at, text }) => at === row.at && text === row.text));
  return found;
}

/** Dimensions are drawn for new parts only. Those of today that were there before, or that measure nothing new, stay away. */
function newDimensions(was, is, drawn, tolerance) {
  const old = [...was.dimensionLines, ...was.dimensions.flatMap(({ lines }) => lines)];
  const oldTexts = [...was.dimensionTexts, ...was.dimensions.flatMap(({ texts }) => texts)];
  const parts = [...drawn.new.lines, ...drawn.new.fills.flat().flatMap(sidesOf).map(([a, b]) => ({ a, b }))];
  const near = lineIndex(parts);
  const atNew = (point) => near(point, point).some(({ a, b }) => toLine(point, a, b) <= AT_NEW_PART);
  const stood = (text) => oldTexts.some((one) => distance(one.at, text.at) <= SAME_SPOT && meaning(one.text).value === meaning(text.text).value);
  const result = { lines: [], texts: [] };
  let leftOut = 0;
  for (const { lines, texts, measured } of is.dimensions) {
    const changed = uncovered(lines, old, tolerance).free.length > 0 || !texts.every(stood);
    if (changed && (measured.length ? measured : lines.flatMap(({ a, b }) => [a, b])).some(atNew)) { result.lines.push(...lines); result.texts.push(...texts); }
    else leftOut += 1;
  }
  result.lines.push(...uncovered(is.dimensionLines, old, tolerance).free);
  for (const text of is.dimensionTexts) if (stood(text)) leftOut += 1; else result.texts.push(text);
  return { drawn: result, leftOut };
}

function toLine(point, a, b) {
  const length = distance(a, b);
  if (!length) return distance(point, a);
  const share = Math.min(1, Math.max(0, dot(minus(point, a), minus(b, a)) / (length * length)));
  return distance(point, [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]);
}

const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

function changesOf(drawn, is, was) {
  const things = ["gone", "new"].flatMap((state) => [
    ...drawn[state].fills.map((loops) => ({ state, kind: "wall", loops, sides: loops.flatMap(sidesOf) })),
    ...drawn[state].lines.map((line) => ({ state, kind: line.role, line, sides: [[line.a, line.b]] })),
  ]);
  const symbols = { gone: symbolsOf(was.lines), new: symbolsOf(is.lines) };
  const groups = placed(things, symbols).map((group) => ({ ...group, texts: [] }));
  const spare = new Map();
  for (const state of ["gone", "new"]) for (const row of drawn[state].texts) spare.set(row.pair, [...(spare.get(row.pair) ?? []), { state, row }]);
  for (const rows of spare.values()) groups.push({ parts: [], texts: rows });

  const nearest = nearestIn(is);
  const inKept = holds(drawn.kept.fills);
  const keys = new Set();
  const keyAt = ([x, y]) => { const key = `${round(x, 1)}/${round(y, 1)}`; let own = key; for (let again = 2; keys.has(own); again += 1) own = `${key}#${again}`; keys.add(own); return own; };
  return groups.map(({ kind, parts, texts }) => {
    const points = [...parts.flatMap(({ sides }) => sides.flat()), ...texts.map(({ row }) => row.middle)];
    const box = boxOf(points);
    const centre = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const of = (state) => {
      const own = parts.filter((part) => part.state === state);
      const walls = own.filter(({ loops }) => loops);
      const count = (role) => symbols[state].filter((symbol) => symbol.role === role && symbol.lines.some((line) => own.some((part) => part.line && part.line.role === role && part.line.origin === line.origin)));
      const [doors, windows] = [count("door"), count("window")];
      const area = walls.reduce((sum, { loops }) => sum + netArea(loops), 0);
      return {
        ...(walls.length ? { wallArea: round(area), wallLength: round(walls.reduce((sum, { loops }) => sum + bandLength(loops), 0)) } : {}),
        ...(doors.length ? { doors: doors.length } : {}), ...(windows.length ? { windows: windows.length } : {}),
        ...(own.length ? { drawn: [...new Set(own.map((part) => part.kind))].sort() } : {}),
        openings: [...doors, ...windows], walls: walls.map(({ loops }) => loops), wallsAt: walls.length ? [0, 1].map((axis) => walls.reduce((sum, { loops }) => sum + middleOf(boxOf(loops[0]))[axis] * netArea(loops), 0) / area) : null,
      };
    };
    const [gone, added] = [of("gone"), of("new")];
    const how = kind === "wall" ? wallMoved(gone, added, inKept) : openingChanged(gone, added);
    for (const side of [gone, added]) { delete side.openings; delete side.walls; delete side.wallsAt; }
    const pair = texts[0]?.row.pair;
    const words = (state) => texts.filter((one) => one.state === state).map(({ row }) => row.text);
    return {
      key: keyAt(centre), box: box.map((one) => round(one, 3)), at: centre.map((one) => round(one, 3)),
      ...(parts.length ? { kind, gone, new: added, ...how } : { text: { ...(pair?.name ? { of: pair.name } : {}), before: words("gone"), after: words("new") }, kind: roleOfText(texts) }),
      ...(!pair?.name && nearest(centre) ? { near: nearest(centre) } : {}),
      ...(isSmall(parts) ? { unsure: ["small"] } : {}),
      parts, rows: texts,
    };
  }).sort((a, b) => Math.round((b.at[1] - a.at[1]) / 3) || a.at[0] - b.at[0]).map((change, index) => ({ number: index + 1, ...change }));
}

/**
 * Each door and window that came, went or moved is one change with the piece of wall it opened or closed.
 * One whose own wall came, went or moved belongs to that wall.
 */
function placed(things, symbols) {
  const rest = new Set(things);
  const openings = ["gone", "new"].flatMap((state) => symbols[state].map((symbol) => {
    const origins = new Set(symbol.lines.map(({ origin }) => origin));
    return { state, role: symbol.role, box: symbol.box, lines: things.filter((thing) => thing.state === state && thing.kind === symbol.role && origins.has(thing.line?.origin)) };
  })).filter(({ lines }) => lines.length);
  const taken = [];
  for (const one of openings) {
    const partner = taken.filter((held) => held.length === 1 && held[0].role === one.role && held[0].state !== one.state && meet(held[0].box, one.box, BESIDE_OPENING))
      .sort((a, b) => distance(middleOf(a[0].box), middleOf(one.box)) - distance(middleOf(b[0].box), middleOf(one.box)))[0];
    if (partner) partner.push(one); else taken.push([one]);
  }
  const groups = [];
  const bridges = [];
  for (const held of taken) {
    const parts = held.flatMap(({ lines }) => lines);
    for (const part of parts) rest.delete(part);
    const fits = ({ sides }, box) => { const own = boxOf(sides.flat()); return meet(own, box, TOLERANCE) && own.every((value, side) => (side < 2 ? value >= box[side] - BESIDE_OPENING : value <= box[side] + BESIDE_OPENING)); };
    const infill = [...rest].filter((part) => part.loops && held.some(({ state, box }) => part.state !== state && fits(part, box)));
    const around = things.some((part) => part.loops && !infill.includes(part) && held.some(({ state, box }) => part.state === state && meet(boxOf(part.sides.flat()), box, TOLERANCE)));
    if (around && !infill.length) { bridges.push({ parts, sides: held.flatMap(({ box: [x1, y1, x2, y2] }) => sidesOf([[x1, y1], [x2, y1], [x2, y2], [x1, y2]])) }); continue; }
    const beside = [...infill, ...[...rest].filter((part) => part.line && (held.some(({ box }) => fits(part, box)) || infill.some(({ sides }) => isAlong(part, sides))))];
    for (const part of beside) rest.delete(part);
    groups.push({ kind: held[0].role, parts: [...parts, ...beside] });
  }
  for (const held of grouped([...rest, ...bridges.map(({ parts, sides }) => ({ bridge: parts, sides }))], ({ sides }) => sides, TOUCHING)) {
    const parts = held.flatMap((part) => part.bridge ?? [part]);
    groups.push({ kind: KINDS.find((kind) => parts.some((part) => part.kind === kind)) ?? "other", parts });
  }
  return groups;
}

const isAlong = ({ line }, sides) => !uncovered([line], sides.map(([a, b]) => ({ a, b })), 2 * TOLERANCE).free.length;
const middleOf = (box) => [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
const meet = (one, other, reach) => one[0] - reach <= other[2] && one[2] + reach >= other[0] && one[1] - reach <= other[3] && one[3] + reach >= other[1];

/** The room whose stamp stands nearest to a point. */
function nearestIn({ texts }) {
  const stamps = stampsOf(texts.filter(({ role }) => ["room", "other"].includes(role))).filter(({ named, rows }) => named.length && rows.length > 1);
  return (point) => { const [nearest] = stamps.map((stamp) => ({ stamp, apart: distance(stamp.at, point) })).sort((a, b) => a.apart - b.apart); return nearest && nameOf(nearest.stamp.rows); };
}
const nameOf = (rows) => rows.filter(({ kind }) => kind === "word" || kind === "number").map(({ text }) => text).join(" ");

/** One door or window that went and one that came: how far it moved, and its width where that changed. */
function openingChanged(gone, added) {
  if (gone.openings.length !== 1 || added.openings.length !== 1) return {};
  const [was, is] = [gone, added].map(({ openings: [{ box }] }) => ({ width: round(Math.max(box[2] - box[0], box[3] - box[1])), box }));
  if (Math.abs(was.width - is.width) > SMALL) return { width: { before: was.width, after: is.width } };
  const movedBy = round(distance(middleOf(was.box), middleOf(is.box)));
  return movedBy > SMALL ? { movedBy } : {};
}

/** How far a wall moved, when the same wall went here and came there. Where it still covers part of its old place, what went is as wide as the way. */
function wallMoved(gone, added, inKept) {
  if (!gone.wallsAt || !added.wallsAt) return {};
  const way = minus(added.wallsAt, gone.wallsAt);
  const far = Math.hypot(...way);
  const shifted = gone.walls.map((loops) => loops.map((loop) => loop.map(([x, y]) => [x + way[0], y + way[1]])));
  const areaOf = (list) => list.reduce((sum, loops) => sum + netArea(loops), 0);
  const { kept } = overlaid(shifted, added.walls, TOLERANCE);
  if (!far || areaOf(kept) < SAME_WALL * Math.max(areaOf(gone.walls), areaOf(added.walls))) return {};
  if (!inKept([(gone.wallsAt[0] + added.wallsAt[0]) / 2, (gone.wallsAt[1] + added.wallsAt[1]) / 2])) return { movedBy: round(far) };
  const reach = gone.walls.flat(2).map((point) => dot(point, [way[0] / far, way[1] / far]));
  return { movedBy: round(Math.max(...reach) - Math.min(...reach), 3) };
}

function roleOfText(texts) {
  if (texts.some(({ row }) => LEVEL_TEXT.test(row.text))) return "level";
  const [{ row }] = texts;
  return row.role === "other" && texts.length > 1 ? "room" : row.role;
}

/** Doors and windows as drawn: the lines of one block, or lines of one kind that touch. */
function symbolsOf(lines) {
  return ["door", "window"].flatMap((role) => {
    const own = lines.filter((line) => line.role === role);
    const blocks = new Map();
    const loose = [];
    for (const line of own) if (line.group) blocks.set(line.group, [...(blocks.get(line.group) ?? []), line]); else loose.push(line);
    return [...blocks.values(), ...grouped(loose, ({ a, b }) => [[a, b]], 0.05)].map((parts) => {
      const box = boxOf(parts.flatMap(({ a, b }) => [a, b]));
      return { role, lines: parts, box, middle: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] };
    });
  });
}

/** Everything lies within two centimetres of how it stood: moved a little, or only drawn again. */
function isSmall(parts) {
  const thin = parts.filter(({ loops }) => loops);
  const lines = parts.filter(({ line }) => line);
  if (!thin.every(({ loops }) => thicknessOf(loops) <= SMALL)) return false;
  const edges = thin.flatMap(({ sides }) => sides.map(([a, b]) => ({ a, b })));
  return parts.length > 0 && ["gone", "new"].every((state) => {
    const [own, others] = [lines.filter((part) => part.state === state), lines.filter((part) => part.state !== state)].map((list) => list.map(({ line }) => line));
    return !uncovered(own, [...others, ...edges], SMALL).free.length;
  });
}

export default async function () {
  const [before, after] = ["before", "after"].map((state) => readDxf(new TextEncoder().encode(sampleDxf(state))));
  return compare(before, after).changes.map(({ parts, rows, ...change }) => change);
}
$f_82c8d7d4$, 'UTF8'), 29971, '82c8d7d40b116573cbfcbe9caa8a79831ae00d7d49c818172872fbb4ba232a5f', true),
  ('scripts/draw-plan.js', convert_to($f_fd9d3f2c$import { PDFDocument, PDFOperator, PDFOperatorNames, StandardFonts, closePath, degrees, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb, setFillingColor, setLineWidth, setStrokingColor, stroke } from "pdf-lib";
import { boxOf, distance } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { middleOfText, widthOf } from "/workspace/skills/plan-revision/scripts/compare.js";
import { wordsOf } from "/workspace/skills/plan-revision/scripts/words.js";

const MM = 72 / 25.4;
const fillEvenOdd = () => PDFOperator.of(PDFOperatorNames.FillEvenOdd);
const SHEETS = [[297, 210], [420, 297], [594, 420], [841, 594], [1189, 841]];
const MARGIN = 12;
const STRIP = 34;
const INK = { kept: [0.45, 0.45, 0.45], gone: [0.93, 0.7, 0], new: [0.85, 0.12, 0.1], dimension: [0, 0, 0], number: [0.1, 0.1, 0.1], question: [0.8, 0.4, 0] };
const FILL = { kept: [0.76, 0.76, 0.76], gone: [1, 0.86, 0.1], new: [0.9, 0.2, 0.16] };
const THICK = { kept: 0.18, gone: 0.35, new: 0.35, dimension: 0.18 };
const ORDER = ["kept", "gone", "new"];

/** The colours a layer gets in the DXF, by the numbers CAD programs share. */
export const LAYERS = {
  kept: { name: "PW_UNVERAENDERT", pen: 8 }, gone: { name: "PW_ENTFAELLT", pen: 2 }, new: { name: "PW_NEU", pen: 1 },
  dimension: { name: "PW_BEMASSUNG", pen: 7 }, number: { name: "PW_NUMMERN", pen: 7 }, question: { name: "PW_ZU_KLAEREN", pen: 30 },
};

const textBox = (text) => {
  const [half, high] = [widthOf(text) / 2, text.height / 2];
  const [x, y] = middleOfText(text);
  const [across, up] = [Math.abs(Math.cos(text.angle)) * half + Math.abs(Math.sin(text.angle)) * high, Math.abs(Math.sin(text.angle)) * half + Math.abs(Math.cos(text.angle)) * high];
  return [x - across, y - up, x + across, y + up];
};
const meet = (one, other) => one[0] < other[2] && one[2] > other[0] && one[1] < other[3] && one[3] > other[1];

/** New values stand beside the old ones where both would lie on each other, and every change gets its number at a free spot. */
export function arranged({ states, dimensions, changes }, metresPerMm) {
  const taken = [...states.kept.texts, ...states.gone.texts, ...dimensions.texts].map(textBox);
  const placed = states.new.texts.map((text) => {
    const own = textBox(text);
    if (!taken.some((box) => meet(own, box))) { taken.push(own); return text; }
    const [middle, wide, high] = [middleOfText(text), own[2] - own[0], own[3] - own[1]];
    const around = boxOf([own, ...(text.beside ?? []).map(textBox)].flatMap(([x1, y1, x2, y2]) => [[x1, y1], [x2, y2]]));
    const gap = text.height * 0.4;
    const spots = [[around[2] + gap + wide / 2, middle[1]], [around[0] - gap - wide / 2, middle[1]], [middle[0], around[1] - gap - high / 2], [middle[0], around[3] + gap + high / 2]].map(([x, y]) => [x - middle[0], y - middle[1]]);
    const boxAt = ([dx, dy]) => [own[0] + dx, own[1] + dy, own[2] + dx, own[3] + dy];
    const [dx, dy] = spots.find((spot) => !taken.some((box) => meet(boxAt(spot), box))) ?? spots[0];
    taken.push(boxAt([dx, dy]));
    return { ...text, at: [text.at[0] + dx, text.at[1] + dy] };
  });
  const radius = 2.6 * metresPerMm;
  const walls = [...states.kept.lines, ...states.new.lines, ...states.gone.lines];
  const numbers = changes.map(({ number, box, unsure }) => {
    const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const [wide, high] = [(box[2] - box[0]) / 2 + 1.6 * radius, (box[3] - box[1]) / 2 + 1.6 * radius];
    const spots = [1, 1.6, 2.4].flatMap((far) => [[wide, 0], [-wide, 0], [0, high], [0, -high], [wide, high], [-wide, high], [wide, -high], [-wide, -high]].map(([dx, dy]) => [x + dx * far, y + dy * far]));
    const costOf = (at) => {
      const own = [at[0] - radius, at[1] - radius, at[0] + radius, at[1] + radius];
      return taken.filter((box) => meet(own, box)).length * 10 + walls.filter(({ a, b }) => nears(at, a, b, radius)).length;
    };
    const at = spots.map((spot, index) => ({ spot, cost: costOf(spot) + index * 0.1 })).sort((one, other) => one.cost - other.cost)[0].spot;
    taken.push([at[0] - radius, at[1] - radius, at[0] + radius, at[1] + radius]);
    return { at, radius, number, unsure: Boolean(unsure?.length) };
  });
  return { states: { ...states, new: { ...states.new, texts: placed } }, dimensions, numbers };
}

function nears([x, y], a, b, reach) {
  if (Math.min(a[0], b[0]) > x + reach || Math.max(a[0], b[0]) < x - reach || Math.min(a[1], b[1]) > y + reach || Math.max(a[1], b[1]) < y - reach) return false;
  const length = distance(a, b);
  const share = length ? Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / (length * length))) : 0;
  return distance([x, y], [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]) < reach;
}

export function extentOf({ states, dimensions }) {
  return boxOf([...ORDER.flatMap((state) => [...states[state].lines.flatMap(({ a, b }) => [a, b]), ...states[state].fills.flat(2), ...states[state].texts.flatMap((text) => { const box = textBox(text); return [[box[0], box[1]], [box[2], box[3]]]; })]), ...dimensions.lines.flatMap(({ a, b }) => [a, b])]);
}

const hex = (colour) => [1, 3, 5].map((from) => Number.parseInt(colour.slice(from, from + 2), 16) / 255);

/** The sheet for the authority at its scale, with the legend, and the list of changes on the pages after it. */
export async function planPdf(plan, { language, scale, title, before, after, rows, materials = [], strike = true }) {
  const words = wordsOf(language);
  const document = await PDFDocument.create();
  document.setTitle(title);
  const [plain, bold] = [await document.embedFont(StandardFonts.Helvetica), await document.embedFont(StandardFonts.HelveticaBold)];
  const known = new Map();
  const fit = (words_) => [...words_].map((sign) => { if (!known.has(sign)) { try { plain.encodeText(sign); known.set(sign, sign); } catch { known.set(sign, sign === "−" ? "-" : "?"); } } return known.get(sign); }).join("");
  const box = extentOf(plan);
  const perMetre = 1000 / scale;
  const [wide, high] = [(box[2] - box[0]) * perMetre + 2 * MARGIN + 12, (box[3] - box[1]) * perMetre + 2 * MARGIN + STRIP + 12];
  const [width, height] = SHEETS.flatMap(([long, short]) => [[long, short], [short, long]]).find(([x, y]) => wide <= x && high <= y) ?? [Math.ceil(Math.max(wide, 210)), Math.ceil(high)];
  const page = document.addPage([width * MM, height * MM]);
  const place = ([x, y]) => [((x - (box[0] + box[2]) / 2) * perMetre + width / 2) * MM, ((y - (box[1] + box[3]) / 2) * perMetre + (height + STRIP) / 2) * MM];

  const areas = (fills, colour) => {
    if (!fills.length) return;
    const operators = [pushGraphicsState(), setFillingColor(rgb(...colour))];
    for (const loops of fills) {
      for (const loop of loops) loop.forEach((corner, index) => operators.push(index ? lineTo(...place(corner)) : moveTo(...place(corner))));
      operators.push(closePath(), fillEvenOdd());
    }
    page.pushOperators(...operators, popGraphicsState());
  };
  const lines = (list, colour, thick) => {
    const operators = [pushGraphicsState(), setStrokingColor(rgb(...colour)), setLineWidth(thick * MM)];
    for (const { a, b } of list) operators.push(moveTo(...place(a)), lineTo(...place(b)), stroke());
    page.pushOperators(...operators, popGraphicsState());
  };
  const write = (text, colour, font = plain, struck = false) => {
    const size = Math.max(text.height * perMetre * MM * 1.38, 3);
    const words_ = fit(text.text);
    const [length, tall] = [font.widthOfTextAtSize(words_, size), size * 0.72];
    const [cos, sin] = [Math.cos(text.angle), Math.sin(text.angle)];
    const [x, y] = place(text.at);
    const from = (dx, dy) => [x + (dx - text.anchor[0] * length) * cos - (dy - text.anchor[1] * tall) * sin, y + (dx - text.anchor[0] * length) * sin + (dy - text.anchor[1] * tall) * cos];
    if (struck) {
      const corners = [from(-size * 0.15, -size * 0.2), from(length + size * 0.15, -size * 0.2), from(length + size * 0.15, tall + size * 0.2), from(-size * 0.15, tall + size * 0.2)];
      page.pushOperators(pushGraphicsState(), setFillingColor(rgb(...FILL.gone)), ...corners.map((corner, index) => (index ? lineTo(...corner) : moveTo(...corner))), closePath(), fillEvenOdd(), popGraphicsState());
    }
    const [startX, startY] = from(0, 0);
    page.drawText(words_, { x: startX, y: startY, size, font, color: rgb(...colour), rotate: degrees((text.angle * 180) / Math.PI) });
    if (struck && strike) page.drawLine({ start: point(from(0, tall / 2)), end: point(from(length, tall / 2)), thickness: 0.2 * MM, color: rgb(...colour) });
  };
  const point = ([x, y]) => ({ x, y });

  for (const state of ORDER) areas(plan.states[state].fills, FILL[state]);
  for (const { fills, colour } of plan.states.new.materials ?? []) areas(fills, hex(colour));
  for (const state of ["kept", "new", "gone"]) lines(plan.states[state].lines, INK[state], THICK[state]);
  lines(plan.dimensions.lines, INK.dimension, THICK.dimension);
  for (const text of plan.states.kept.texts) write(text, INK.kept);
  for (const text of plan.states.gone.texts) write(text, [0.25, 0.25, 0.25], plain, true);
  for (const text of plan.states.new.texts) write(text, INK.new, bold);
  for (const text of plan.dimensions.texts) write(text, INK.dimension);
  for (const { at, radius, number, unsure } of plan.numbers) {
    const [x, y] = place(at);
    page.drawCircle({ x, y, size: radius * perMetre * MM, color: rgb(...(unsure ? INK.question : INK.number)) });
    const label = unsure ? `${number}?` : String(number);
    const size = label.length > 2 ? 6.5 : 8;
    page.drawText(label, { x: x - bold.widthOfTextAtSize(label, size) / 2, y: y - size * 0.35, size, font: bold, color: rgb(1, 1, 1) });
  }

  const say = (words_, x, y, size, font = plain, onto = page) => onto.drawText(fit(words_), { x: x * MM, y: y * MM, size, font, color: rgb(0.1, 0.1, 0.1) });
  page.drawLine({ start: { x: MARGIN * MM, y: STRIP * MM }, end: { x: (width - MARGIN) * MM, y: STRIP * MM }, thickness: 0.5 });
  say(title, MARGIN, STRIP - 7, 13, bold);
  say(`${words.scale} 1:${scale}`, width - MARGIN - 24, STRIP - 7, 10, bold);
  say(`${words.before}: ${before}`, MARGIN, STRIP - 13, 8);
  say(`${words.after}: ${after}`, MARGIN, STRIP - 17.5, 8);
  let x = MARGIN;
  const swatch = (label, colour) => {
    page.drawRectangle({ x: x * MM, y: (STRIP - 26) * MM, width: 5 * MM, height: 4 * MM, color: rgb(...colour), borderColor: rgb(0.35, 0.35, 0.35), borderWidth: 0.4 });
    say(label, x + 6.5, STRIP - 25, 8);
    x += 6.5 + plain.widthOfTextAtSize(fit(label), 8) / MM + 6;
  };
  for (const state of ORDER) swatch(words[state], FILL[state]);
  for (const { name, colour } of materials) swatch(`${words.new}: ${name}`, hex(colour));
  if (plan.dimensions.lines.length) swatch(words.dimension, INK.dimension);
  if (plan.numbers.some(({ unsure }) => unsure)) swatch(words.unsure, INK.question);
  listPages(document, { plain, bold, fit, say, words, title, rows });
  return document.save();
}

function listPages(document, { plain, bold, fit, say, words, title, rows }) {
  const [width, height, columns] = [210, 297, [[MARGIN + 6, 12], [MARGIN + 20, 56], [MARGIN + 80, 46], [MARGIN + 130, 56]]];
  let [page, y] = [null, 0];
  const start = () => {
    page = document.addPage([width * MM, height * MM]);
    say(`${words.list}: ${title}`, MARGIN + 6, height - 20, 13, bold, page);
    [words.number, words.what, words.where, words.detail].forEach((head, index) => say(head, columns[index][0], height - 30, 9, bold, page));
    page.drawLine({ start: { x: (MARGIN + 6) * MM, y: (height - 32) * MM }, end: { x: (width - MARGIN) * MM, y: (height - 32) * MM }, thickness: 0.5 });
    y = height - 38;
  };
  const wrapped = (given, wide) => {
    const parts = [];
    for (const word of fit(given).split(" ")) {
      const longer = parts.length ? `${parts.at(-1)} ${word}` : word;
      if (parts.length && plain.widthOfTextAtSize(longer, 9) <= wide * MM) parts[parts.length - 1] = longer; else parts.push(word);
    }
    return parts;
  };
  start();
  if (!rows.length) say(words.noChanges, columns[0][0], y, 9, plain, page);
  for (const { number, title: what, where, detail, unsure } of rows) {
    const cells = [[`${number}${unsure ? " ?" : ""}`], wrapped(what, columns[1][1]), wrapped(where, columns[2][1]), wrapped(detail, columns[3][1])];
    const deep = Math.max(...cells.map((cell) => cell.length)) * 4.4 + 2.4;
    if (y - deep < MARGIN) start();
    cells.forEach((cell, index) => cell.forEach((row, step) => say(row, columns[index][0], y - step * 4.4, 9, index === 0 ? bold : plain, page)));
    y -= deep;
  }
}

/** The same drawing as DXF (AutoCAD 2000), in the unit and at the place of today's plan. Reads in Archicad, AutoCAD, Vectorworks and Revit. */
export function planDxf(plan, { unit, layers = {}, strike = true, materials = [] }) {
  const named = Object.fromEntries(Object.entries(LAYERS).map(([key, layer]) => [key, { ...layer, ...layers[key] }]));
  materials.forEach(({ name, pen }, index) => { named[`material${index}`] = { name: `${named.new.name}_${name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`, pen: pen ?? 1 }; });
  const out = [];
  let handle = 0x100;
  const next = () => (handle++).toString(16).toUpperCase();
  const put = (...pairs) => { for (let index = 0; index < pairs.length; index += 2) out.push(`${pairs[index]}\n${pairs[index + 1]}`); };
  const safe = (words) => words.replace(/[^\x20-\x7e]/g, (sign) => `\\U+${sign.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
  const n = (value) => Number((value / unit).toFixed(6));
  const box = extentOf(plan);
  const table = (name, own, records) => {
    put(0, "TABLE", 2, name, 5, own, 330, 0, 100, "AcDbSymbolTable", 70, records.length);
    for (const record of records) record(own);
    put(0, "ENDTAB");
  };
  const record = (type, kind, ...pairs) => (own) => put(0, type, type === "DIMSTYLE" ? 105 : 5, next(), 330, own, 100, "AcDbSymbolTableRecord", 100, kind, ...pairs);
  const [modelRecord, paperRecord] = ["1F", "1B"];

  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$DWGCODEPAGE", 3, "ANSI_1252", 9, "$INSUNITS", 70, unit === 0.001 ? 4 : unit === 0.01 ? 5 : unit === 0.1 ? 14 : unit === 0.0254 ? 1 : unit === 0.3048 ? 2 : 6, 9, "$MEASUREMENT", 70, 1, 9, "$EXTMIN", 10, n(box[0]), 20, n(box[1]), 30, 0, 9, "$EXTMAX", 10, n(box[2]), 20, n(box[3]), 30, 0, 9, "$HANDSEED", 5, "FFFFFF", 0, "ENDSEC");
  put(0, "SECTION", 2, "CLASSES", 0, "ENDSEC", 0, "SECTION", 2, "TABLES");
  table("VPORT", "8", [record("VPORT", "AcDbViewportTableRecord", 2, "*Active", 70, 0, 10, 0, 20, 0, 11, 1, 21, 1, 12, n((box[0] + box[2]) / 2), 22, n((box[1] + box[3]) / 2), 40, n(box[3] - box[1]) * 1.1, 41, 1.5)]);
  table("LTYPE", "5", ["ByBlock", "ByLayer", "Continuous"].map((name) => record("LTYPE", "AcDbLinetypeTableRecord", 2, name, 70, 0, 3, name === "Continuous" ? "Solid line" : "", 72, 65, 73, 0, 40, 0)));
  table("LAYER", "2", [record("LAYER", "AcDbLayerTableRecord", 2, "0", 70, 0, 62, 7, 6, "Continuous", 390, "F"), ...Object.values(named).map(({ name, pen }) => record("LAYER", "AcDbLayerTableRecord", 2, safe(name), 70, 0, 62, pen, 6, "Continuous", 390, "F"))]);
  table("STYLE", "3", [record("STYLE", "AcDbTextStyleTableRecord", 2, "Standard", 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 0.2, 3, "arial.ttf", 4, "")]);
  table("VIEW", "6", []);
  table("UCS", "7", []);
  table("APPID", "9", [record("APPID", "AcDbRegAppTableRecord", 2, "ACAD", 70, 0)]);
  put(0, "TABLE", 2, "DIMSTYLE", 5, "A", 330, 0, 100, "AcDbSymbolTable", 70, 1, 100, "AcDbDimStyleTable", 0, "DIMSTYLE", 105, next(), 330, "A", 100, "AcDbSymbolTableRecord", 100, "AcDbDimStyleTableRecord", 2, "Standard", 70, 0, 0, "ENDTAB");
  put(0, "TABLE", 2, "BLOCK_RECORD", 5, "1", 330, 0, 100, "AcDbSymbolTable", 70, 2);
  for (const [name, own, layout] of [["*Model_Space", modelRecord, "22"], ["*Paper_Space", paperRecord, "1E"]]) put(0, "BLOCK_RECORD", 5, own, 330, 1, 100, "AcDbSymbolTableRecord", 100, "AcDbBlockTableRecord", 2, name, 340, layout);
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "BLOCKS");
  for (const [name, own] of [["*Model_Space", modelRecord], ["*Paper_Space", paperRecord]]) put(0, "BLOCK", 5, next(), 330, own, 100, "AcDbEntity", 8, 0, 100, "AcDbBlockBegin", 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, "", 0, "ENDBLK", 5, next(), 330, own, 100, "AcDbEntity", 8, 0, 100, "AcDbBlockEnd");
  put(0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");

  const entity = (type, layer, ...pairs) => put(0, type, 5, next(), 330, modelRecord, 100, "AcDbEntity", 8, safe(named[layer].name), ...pairs);
  const area = (loops, layer) => {
    entity("HATCH", layer, 100, "AcDbHatch", 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, 2, "SOLID", 70, 1, 71, 0, 91, loops.length);
    loops.forEach((loop, index) => put(92, index ? 2 : 3, 72, 0, 73, 1, 93, loop.length, ...loop.flatMap(([x, y]) => [10, n(x), 20, n(y)]), 97, 0));
    put(75, 0, 76, 1, 98, 0);
  };
  const line = ({ a, b }, layer) => entity("LINE", layer, 100, "AcDbLine", 10, n(a[0]), 20, n(a[1]), 30, 0, 11, n(b[0]), 21, n(b[1]), 31, 0);
  const words = (text, layer, colour) => {
    const [across, up] = [Math.round(text.anchor[0] * 2), text.anchor[1] === 0 ? 0 : text.anchor[1] === 1 ? 3 : 2];
    const spot = [10, n(text.at[0]), 20, n(text.at[1]), 30, 0];
    entity("TEXT", layer, ...(colour ? [62, colour] : []), 100, "AcDbText", ...spot, 40, n(text.height), 1, safe(text.text), 50, Number(((text.angle * 180) / Math.PI).toFixed(6)), 72, across, ...(across || up ? [11, n(text.at[0]), 21, n(text.at[1]), 31, 0] : []), 100, "AcDbText", 73, up);
  };
  for (const state of ORDER) for (const loops of plan.states[state].fills) area(loops, state);
  (plan.states.new.materials ?? []).forEach(({ fills }, index) => { for (const loops of fills) area(loops, `material${index}`); });
  for (const state of ["kept", "new", "gone"]) for (const one of plan.states[state].lines) line(one, state);
  for (const text of plan.states.gone.texts) {
    const [half, high, [x, y]] = [widthOf(text) / 2 + text.height * 0.15, text.height * 0.75, middleOfText(text)];
    const at = (dx, dy) => [x + dx * Math.cos(text.angle) - dy * Math.sin(text.angle), y + dx * Math.sin(text.angle) + dy * Math.cos(text.angle)];
    area([[at(-half, -high), at(half, -high), at(half, high), at(-half, high)]], "gone");
    words(text, "gone", 7);
    if (strike) entity("LINE", "gone", 62, 7, 100, "AcDbLine", 10, n(at(-half, 0)[0]), 20, n(at(-half, 0)[1]), 30, 0, 11, n(at(half, 0)[0]), 21, n(at(half, 0)[1]), 31, 0);
  }
  for (const state of ["kept", "new"]) for (const text of plan.states[state].texts) words(text, state);
  for (const one of plan.dimensions.lines) line(one, "dimension");
  for (const text of plan.dimensions.texts) words(text, "dimension");
  for (const { at, radius, number, unsure } of plan.numbers) {
    const layer = unsure ? "question" : "number";
    entity("CIRCLE", layer, 100, "AcDbCircle", 10, n(at[0]), 20, n(at[1]), 30, 0, 40, n(radius));
    words({ text: unsure ? `${number}?` : String(number), at, height: radius * 0.9, angle: 0, anchor: [0.5, 0.5] }, layer);
  }
  put(0, "ENDSEC", 0, "SECTION", 2, "OBJECTS");
  put(0, "DICTIONARY", 5, "C", 330, 0, 100, "AcDbDictionary", 281, 1, 3, "ACAD_GROUP", 350, "D", 3, "ACAD_LAYOUT", 350, "1A", 3, "ACAD_PLOTSTYLENAME", 350, "E");
  put(0, "DICTIONARY", 5, "D", 330, "C", 100, "AcDbDictionary", 281, 1);
  put(0, "ACDBDICTIONARYWDFLT", 5, "E", 330, "C", 100, "AcDbDictionary", 281, 1, 3, "Normal", 350, "F", 100, "AcDbDictionaryWithDefault", 340, "F");
  put(0, "ACDBPLACEHOLDER", 5, "F", 330, "E");
  put(0, "DICTIONARY", 5, "1A", 330, "C", 100, "AcDbDictionary", 281, 1, 3, "Layout1", 350, "1E", 3, "Model", 350, "22");
  for (const [name, own, block, order, flags] of [["Layout1", "1E", paperRecord, 1, 0], ["Model", "22", modelRecord, 0, 1024]]) put(0, "LAYOUT", 5, own, 330, "1A", 100, "AcDbPlotSettings", 1, "", 4, "", 6, "", 40, 0, 41, 0, 42, 0, 43, 0, 44, 0, 45, 0, 46, 0, 47, 0, 48, 0, 49, 0, 140, 0, 141, 0, 142, 1, 143, 1, 70, flags, 72, 1, 73, 0, 74, 5, 7, "", 75, 16, 147, 1, 148, 0, 149, 0, 100, "AcDbLayout", 1, name, 70, 1, 71, order, 10, 0, 20, 0, 11, 420, 21, 297, 12, 0, 22, 0, 32, 0, 14, 0, 24, 0, 34, 0, 15, 0, 25, 0, 35, 0, 146, 0, 13, 0, 23, 0, 33, 0, 16, 1, 26, 0, 36, 0, 17, 0, 27, 1, 37, 0, 76, 0, 330, block);
  put(0, "ENDSEC", 0, "EOF");
  return `${out.join("\n")}\n`;
}

export default async function () {
  const text = { text: "20,70 m²", at: [2, 2], height: 0.2, angle: 0, anchor: [0, 0] };
  const nothing = { lines: [], fills: [], texts: [] };
  const plan = arranged({ states: { kept: { ...nothing, lines: [{ a: [0, 0], b: [5, 0] }] }, gone: { ...nothing, texts: [text] }, new: { ...nothing, texts: [{ ...text, text: "13,05 m²", beside: [text] }] } }, dimensions: nothing, changes: [{ number: 1, box: [2, 2, 3, 2.2] }] }, 0.1);
  return { dxf: planDxf(plan, { unit: 1 }).length, pdf: (await planPdf(plan, { language: "en", scale: 100, title: "Ground floor", before: "A", after: "B", rows: [] })).length, beside: plan.states.new.texts[0].at };
}
$f_fd9d3f2c$, 'UTF8'), 21136, 'fd9d3f2c9af964c0efed1f030a9d4eebb15c26d94eef54379fbe42ae3e698bf7', true),
  ('scripts/geometry.js', convert_to($f_7cf9f9ab$/** Lines and areas nearer than this are the same: two exports of one wall differ by less. Metres. */
export const TOLERANCE = 0.003;
const SPECK = 0.005;
const CELL = 0.5;
const TURN = Math.PI / 36;

export const minus = ([ax, ay], [bx, by]) => [ax - bx, ay - by];
export const cross = ([ax, ay], [bx, by]) => ax * by - ay * bx;
export const dot = ([ax, ay], [bx, by]) => ax * bx + ay * by;
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const along = (a, way, by) => [a[0] + way[0] * by, a[1] + way[1] * by];
export const sidesOf = (loop) => loop.map((corner, index) => [corner, loop[(index + 1) % loop.length]]);
export const areaOf = (loop) => sidesOf(loop).reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2;
const lengthOf = (loop) => sidesOf(loop).reduce((sum, [a, b]) => sum + distance(a, b), 0);
export const wayOf = (a, b) => { const length = distance(a, b); return [(b[0] - a[0]) / length, (b[1] - a[1]) / length]; };

export function boxOf(points) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    if (x < box[0]) box[0] = x;
    if (y < box[1]) box[1] = y;
    if (x > box[2]) box[2] = x;
    if (y > box[3]) box[3] = y;
  }
  return box;
}

export function isInside([x, y], loops) {
  let within = false;
  for (const loop of loops) for (let index = 0, last = loop.length - 1; index < loop.length; last = index, index += 1) {
    const [[x1, y1], [x2, y2]] = [loop[last], loop[index]];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) within = !within;
  }
  return within;
}

/** The points of an arc from angle `from` turning by `by`; `across` is the second half axis of an ellipse. */
export function arcPoints([x, y], long, across, from, by) {
  const steps = Math.max(2, Math.ceil(Math.abs(by) / TURN - 1e-6));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = from + (by * index) / steps;
    return [x + long[0] * Math.cos(angle) + across[0] * Math.sin(angle), y + long[1] * Math.cos(angle) + across[1] * Math.sin(angle)];
  });
}

function* cellsAlong(a, b, size) {
  const steps = Math.max(1, Math.ceil(distance(a, b) / size));
  let before = null;
  for (let index = 0; index <= steps; index += 1) {
    const [x, y] = [a[0] + ((b[0] - a[0]) * index) / steps, a[1] + ((b[1] - a[1]) * index) / steps];
    const cell = `${Math.floor(x / size)},${Math.floor(y / size)}`;
    if (cell !== before) yield [Math.floor(x / size), Math.floor(y / size)];
    before = cell;
  }
}

/** Finds the lines near a line without looking at all of them. */
export function lineIndex(lines, size = CELL) {
  const cells = new Map();
  lines.forEach((line, at) => {
    for (const [x, y] of cellsAlong(line.a, line.b, size)) {
      const key = `${x},${y}`;
      const held = cells.get(key);
      if (!held) cells.set(key, [at]);
      else if (held.at(-1) !== at) held.push(at);
    }
  });
  return (a, b) => {
    const found = new Set();
    for (const [x, y] of cellsAlong(a, b, size)) for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (const at of cells.get(`${x + dx},${y + dy}`) ?? []) found.add(at);
    return [...found].map((at) => lines[at]);
  };
}

/** What of each line no line of `others` covers, and what one does: walls drawn in other pieces are still the same walls. */
export function uncovered(lines, others, tolerance = TOLERANCE) {
  const near = lineIndex(others);
  const [free, covered] = [[], []];
  for (const line of lines) {
    const length = distance(line.a, line.b);
    if (length < 1e-9) continue;
    const way = wayOf(line.a, line.b);
    const spans = [];
    for (const { a, b } of near(line.a, line.b)) {
      const [from, to] = [minus(a, line.a), minus(b, line.a)];
      let [start, end] = [dot(from, way), dot(to, way)];
      let [offStart, offEnd] = [cross(way, from), cross(way, to)];
      if (start > end) [start, end, offStart, offEnd] = [end, start, offEnd, offStart];
      if (end - start < 1e-9 || end < -tolerance || start > length + tolerance) continue;
      const offAt = (at) => offStart + ((offEnd - offStart) * (Math.min(end, Math.max(start, at)) - start)) / (end - start);
      if (Math.max(Math.abs(offAt(0)), Math.abs(offAt(length))) > tolerance) continue;
      spans.push([start - tolerance, end + tolerance]);
    }
    spans.sort((one, other) => one[0] - other[0]);
    let at = 0;
    const cut = (into, from, to) => { if (to - from > (into === free ? Math.min(SPECK, length / 2) : 1e-9)) into.push({ ...line, a: along(line.a, way, from), b: along(line.a, way, to) }); };
    for (const [start, end] of spans) {
      if (end <= at) continue;
      if (start > at) { cut(free, at, Math.min(start, length)); at = Math.min(start, length); }
      cut(covered, at, Math.min(end, length));
      at = Math.min(end, length);
      if (at >= length) break;
    }
    if (at < length) cut(free, at, length);
  }
  return { free, covered };
}

function knots(tolerance) {
  const [points, cells] = [[], new Map()];
  const of = (point) => {
    const [column, row] = point.map((one) => Math.floor(one / tolerance));
    let nearest = -1;
    for (let x = column - 1; x <= column + 1; x += 1) for (let y = row - 1; y <= row + 1; y += 1) for (const at of cells.get(`${x},${y}`) ?? []) {
      if (distance(points[at], point) <= (nearest < 0 ? tolerance : distance(points[nearest], point))) nearest = at;
    }
    if (nearest >= 0) return nearest;
    points.push(point);
    const key = `${column},${row}`;
    cells.set(key, [...(cells.get(key) ?? []), points.length - 1]);
    return points.length - 1;
  };
  return { points, of };
}

/** The lines cut at every crossing, each piece once, between numbered knots. */
function network(segments, tolerance) {
  const net = knots(tolerance);
  let edges = new Map();
  const add = (into, from, to) => { if (from !== to) into.set(from < to ? `${from}>${to}` : `${to}>${from}`, [from, to]); };
  for (const [a, b] of segments) add(edges, net.of(a), net.of(b));
  for (let round = 0; round < 3; round += 1) {
    const lines = [...edges.values()].map(([from, to]) => ({ a: net.points[from], b: net.points[to], from, to }));
    const near = lineIndex(lines);
    const cut = new Map();
    let crossed = false;
    for (const line of lines) {
      const [length, way] = [distance(line.a, line.b), wayOf(line.a, line.b)];
      const stops = new Map([[line.from, 0], [line.to, length]]);
      for (const other of near(line.a, line.b)) {
        if (other === line) continue;
        for (const knot of [other.from, other.to]) {
          const reach = minus(net.points[knot], line.a);
          const at = dot(reach, way);
          if (at > 0 && at < length && Math.abs(cross(way, reach)) <= tolerance) stops.set(knot, at);
        }
        const side = minus(other.b, other.a);
        const slope = cross(way, side);
        if (Math.abs(slope) < 1e-9) continue;
        const reach = minus(other.a, line.a);
        const [at, share] = [cross(reach, side) / slope, cross(reach, way) / slope];
        if (at > 0 && at < length && share > 0 && share < 1) stops.set(net.of(along(line.a, way, at)), at);
      }
      if (stops.size > 2) crossed = true;
      const order = [...stops].sort((one, other) => one[1] - other[1]);
      for (let index = 1; index < order.length; index += 1) add(cut, order[index - 1][0], order[index][0]);
    }
    edges = cut;
    if (!crossed) break;
  }
  return { points: net.points, edges: [...edges.values()] };
}

/** The faces the edges close off: { loops } with the outline first and what stands inside it after. */
function facesOf({ points, edges }) {
  const around = new Map();
  for (const [from, to] of edges) for (const [one, other] of [[from, to], [to, from]]) {
    if (!around.has(one)) around.set(one, []);
    around.get(one).push(other);
  }
  const rank = new Map();
  for (const [knot, ends] of around) {
    const angle = (end) => Math.atan2(points[end][1] - points[knot][1], points[end][0] - points[knot][0]);
    ends.sort((one, other) => angle(one) - angle(other));
    ends.forEach((end, index) => rank.set(`${knot}>${end}`, index));
  }
  const [used, outlines, islands] = [new Set(), [], []];
  for (const edge of edges) for (const [start, first] of [edge, [edge[1], edge[0]]]) {
    if (used.has(`${start}>${first}`)) continue;
    const loop = [];
    for (let [from, to] = [start, first]; !used.has(`${from}>${to}`); ) {
      used.add(`${from}>${to}`);
      loop.push(points[from]);
      const ends = around.get(to);
      [from, to] = [to, ends[(rank.get(`${to}>${from}`) - 1 + ends.length) % ends.length]];
    }
    const area = areaOf(loop);
    if (area > 1e-9) outlines.push({ loops: [loop], area, box: boxOf(loop) });
    else if (area < -1e-9) islands.push({ loop, area, box: boxOf(loop) });
  }
  outlines.sort((one, other) => one.area - other.area);
  for (const { loop, area, box } of islands) {
    const holder = outlines.find((face) => face.area > -area + 1e-9 && face.box[0] <= box[0] && face.box[1] <= box[1] && face.box[2] >= box[2] && face.box[3] >= box[3] && isInside(loop[0], [face.loops[0]]) && isInside(between(loop[0], loop[1]), [face.loops[0]]));
    if (holder) holder.loops.push(loop);
  }
  return outlines;
}

const between = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function pointIn(loops) {
  const sides = loops.flatMap(sidesOf).sort((one, other) => distance(...other) - distance(...one)).slice(0, 12);
  for (const reach of [0.01, 0.002, 0.0005, 0.00005]) for (const [a, b] of sides) {
    const way = wayOf(a, b);
    const point = along(between(a, b), [-way[1], way[0]], reach);
    if (isInside(point, loops)) return point;
  }
  return null;
}

/** How thick a face is; a band as long as you like has the thickness of the band. */
export const thicknessOf = (loops) => (2 * Math.abs(loops.reduce((sum, loop) => sum + areaOf(loop), 0))) / loops.reduce((sum, loop) => sum + lengthOf(loop), 0);
export const netArea = (loops) => Math.abs(loops.reduce((sum, loop) => sum + areaOf(loop), 0));

/** How long a wall is, from its outline on the plan. */
export function bandLength(loops) {
  const [area, half] = [netArea(loops), loops.reduce((sum, loop) => sum + lengthOf(loop), 0) / 2];
  return loops.length === 1 && half * half > 4 * area ? (half + Math.sqrt(half * half - 4 * area)) / 2 : area / thicknessOf(loops);
}

export const holds = (areas) => {
  const boxed = areas.map((loops) => ({ loops, box: boxOf(loops.flat()) }));
  return ([x, y]) => boxed.some(({ loops, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && isInside([x, y], loops));
};

/** Two sets of areas laid over each other: what both have, what only the first and what only the second has. Each area is a list of loops. */
export function overlaid(before, after, tolerance = TOLERANCE) {
  const net = network([...before, ...after].flat().flatMap(sidesOf), tolerance);
  const [inBefore, inAfter] = [holds(before), holds(after)];
  const kindOf = (loops) => {
    const point = pointIn(loops);
    if (!point) return "none";
    const [was, is] = [inBefore(point), inAfter(point)];
    return was && is ? "kept" : was ? "gone" : is ? "new" : "none";
  };
  const kinds = new Map();
  for (const face of facesOf(net)) {
    let kind = kindOf(face.loops);
    if ((kind === "gone" || kind === "new") && thicknessOf(face.loops) < SPECK) kind = inBefore(pointIn(face.loops)) ? "gone speck" : "new speck";
    for (const loop of face.loops) for (const [a, b] of sidesOf(loop)) kinds.set(keyOf(a, b), kind);
  }
  const plain = (kind) => (kind?.endsWith("speck") ? "kept" : kind ?? "none");
  const result = { kept: [], gone: [], new: [] };
  for (const kind of Object.keys(result)) {
    const border = net.edges.filter(([from, to]) => {
      const [a, b] = [net.points[from], net.points[to]];
      return (plain(kinds.get(keyOf(a, b))) === kind) !== (plain(kinds.get(keyOf(b, a))) === kind);
    });
    for (const { loops } of facesOf({ points: net.points, edges: border })) {
      const [a, b] = loops[0];
      if (plain(kinds.get(keyOf(a, b))) === kind && thicknessOf(loops) >= SPECK) result[kind].push(loops.map(straightened));
    }
  }
  return result;
}

const keyOf = (a, b) => `${a[0]},${a[1]}>${b[0]},${b[1]}`;

function straightened(loop) {
  const kept = loop.filter((corner, index) => {
    const [before, after] = [loop.at(index - 1), loop[(index + 1) % loop.length]];
    return distance(before, after) < 1e-9 || Math.abs(cross(wayOf(before, after), minus(corner, before))) > 1e-6;
  });
  return kept.length > 2 ? kept : loop;
}

/** The narrow faces between lines: a wall drawn as outlines only. */
export function bandsBetween(lines, thinnest, thickest) {
  return facesOf(network(lines.map(({ a, b }) => [a, b]), TOLERANCE)).map(({ loops }) => loops).filter((loops) => { const thick = thicknessOf(loops); return thick >= thinnest && thick <= thickest; });
}

/** Groups of things that stand nearer to each other than about `reach`. */
export function grouped(things, outlineOf, reach) {
  const parent = things.map((_, index) => index);
  const root = (at) => { while (parent[at] !== at) at = parent[at] = parent[parent[at]]; return at; };
  const cells = new Map();
  things.forEach((thing, at) => {
    for (const [a, b] of outlineOf(thing)) for (const [x, y] of cellsAlong(a, b, reach)) for (let dx = 0; dx <= 1; dx += 1) for (let dy = 0; dy <= 1; dy += 1) {
      const key = `${x + dx},${y + dy}`;
      if (cells.has(key)) parent[root(at)] = root(cells.get(key));
      else cells.set(key, at);
    }
  });
  const groups = new Map();
  things.forEach((thing, at) => { const key = root(at); groups.set(key, [...(groups.get(key) ?? []), thing]); });
  return [...groups.values()];
}

export default async function () {
  const box = (x, y, width, height) => [[[x, y], [x + width, y], [x + width, y + height], [x, y + height]]];
  const { kept, gone, new: added } = overlaid([box(0, 0, 4, 0.3)], [box(0, 0, 1, 0.3), box(1.9, 0, 2.1, 0.3), box(4, 0, 0.3, 2)]);
  return { kept: kept.map(netArea), gone: gone.map(netArea), added: added.map(netArea) };
}
$f_7cf9f9ab$, 'UTF8'), 14148, '7cf9f9abafe4f125bc568caf16c1578ee1d9282e378a33b9109fcd12afff6c83', true),
  ('scripts/plan-revision.js', convert_to($f_6739fbc6$import { readFile, writeFile } from "node:fs/promises";
import { compare, layersOf } from "/workspace/skills/plan-revision/scripts/compare.js";
import { LAYERS, arranged, planDxf, planPdf } from "/workspace/skills/plan-revision/scripts/draw-plan.js";
import { overlaid } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { readDxf } from "/workspace/skills/plan-revision/scripts/read-dxf.js";
import { readPdf } from "/workspace/skills/plan-revision/scripts/read-pdf.js";
import { sampleDxf } from "/workspace/skills/plan-revision/scripts/sample-plans.js";
import { disagreements } from "/workspace/skills/plan-revision/scripts/twins.js";
import { described, wordsOf } from "/workspace/skills/plan-revision/scripts/words.js";

const TOLERANCES = { dxf: 0.003, model: 0.006, pdf: 0.008 };
const STATES = ["unchanged", "changed", "open"];

/**
 * The approved state of one story against the one of today: what changed, and the plan of it as PDF and DXF.
 *
 * before, after   { file, twin, plan, label, metres, page, scale }. `file` is a DXF, or a PDF plotted from CAD; `twin` the PDF of the same
 *                 plan, whose figures are compared with the DXF. `plan` instead of `file` is what readFiledModel or readOpenModel answers.
 *                 `label` stands on the sheet, such as "Bescheid 04.03.2026". `metres`: one unit of a DXF that names none. `page`, `scale`: of a PDF
 * title, scale    of the sheet, such as "Planwechsel Erdgeschoß" and 100
 * write           path without ending; both files are written there. Without it nothing is written
 * settled         { "<key>": "unchanged" | "changed" | "open" }: what the person said about a change. Unchanged is drawn grey and leaves the list
 * titles          { "<key>": "..." } better words for a change in the list
 * roles, tolerance, shift, leaveOut   as in compare
 * colours         [{ layers: ["<layer>"], name, colour: "#1c1c1c", pen }] for new walls in the colour of their material, by the layer they are on
 * layers, strike  { gone: { name, pen } } names and pens in the DXF; strike false leaves old values without a line through them
 */
export async function planRevision({ before, after, title, scale = 100, language = "de", write, settled = {}, titles = {}, roles, tolerance, shift, leaveOut, colours = [], layers, strike }) {
  wordsOf(language);
  const [was, is] = [await opened(before), await opened(after)];
  const found = compare(was.plan, is.plan, { roles, shift, leaveOut, tolerance: tolerance ?? Math.max(TOLERANCES[was.kind], TOLERANCES[is.kind]) });
  const twins = [
    ...(was.twin ?? []).map((one) => ({ ...one, at: [one.at[0] + found.laid.shift[0], one.at[1] + found.laid.shift[1]] })), ...(is.twin ?? []),
  ].map(({ dxf, pdf, at }) => ({ key: `${dxf}|${pdf}@${at.map((one) => one.toFixed(1)).join("/")}`, box: [...at, ...at], at, near: found.nearest(at), twin: { dxf, pdf }, unsure: ["twin"], parts: [], rows: [] }));

  const every = [...found.changes, ...twins];
  const keys = new Set(every.map(({ key }) => key));
  for (const key of [...Object.keys(settled), ...Object.keys(titles)]) if (!keys.has(key)) throw new Error(`There is no change ${key}. A key holds as long as the plans stay the same; run once without \`settled\` and take the keys from there.`);
  for (const state of Object.values(settled)) if (!STATES.includes(state)) throw new Error(`"${state}" settles nothing: say ${STATES.join(", ")}.`);
  const changes = every.filter((change) => settled[change.key] !== "unchanged" && !(change.twin && settled[change.key] === "changed"))
    .map((change, index) => ({ ...change, number: index + 1, unsure: settled[change.key] === "changed" ? [] : settled[change.key] === "open" ? change.unsure ?? ["open"] : change.unsure ?? [] }));
  const rows = changes.map((change) => { const words = described(change, language); return { number: change.number, key: change.key, ...words, title: titles[change.key] ?? words.title, unsure: change.unsure.length > 0 }; });

  const states = statesOf(found, changes, every.filter(({ key }) => settled[key] === "unchanged"));
  if (colours.length) inMaterials(states, found.wallsOfToday, colours);
  const files = [];
  if (write) {
    const plan = arranged({ states, dimensions: found.dimensions, changes }, scale / 1000);
    const name = write.slice(write.lastIndexOf("/") + 1);
    await writeFile(`${write}.pdf`, await planPdf(plan, { language, scale, title: title ?? name, before: labelOf(before), after: labelOf(after), rows, materials: colours, strike }));
    await writeFile(`${write}.dxf`, planDxf(plan, { unit: is.kind === "dxf" ? is.plan.unit : 1, layers, strike, materials: colours }));
    files.push(`${write}.pdf`, `${write}.dxf`);
  }
  return {
    changes: rows, unsure: rows.filter(({ unsure }) => unsure).map(({ number }) => number), files,
    laid: { ...found.laid, share: Math.round(found.laid.share * 100) / 100 }, notes: notesOf(found.notes, was, is),
    layers: { before: layersOf(was.plan, roles), after: layersOf(is.plan, roles) },
  };
}

const labelOf = ({ label, file }) => label ?? file?.slice(file.lastIndexOf("/") + 1) ?? "";

async function opened({ file, twin, plan, metres, page, scale }) {
  if (plan) return { plan, kind: "model" };
  const bytes = await readFile(file);
  if (String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return { plan: await readPdf(bytes, { page, scale }), kind: "pdf" };
  const drawing = readDxf(bytes, { metres });
  if (!twin) return { plan: drawing, kind: "dxf" };
  const found = disagreements(drawing, await readPdf(await readFile(twin), { page, scale }));
  return { plan: drawing, kind: "dxf", twin: found ?? [], twinUnread: found === null };
}

function statesOf({ kept }, changes, asBefore) {
  const states = { kept: { fills: [...kept.fills], lines: [...kept.lines], texts: [...kept.texts] }, gone: { fills: [], lines: [], texts: [] }, new: { fills: [], lines: [], texts: [] } };
  const put = (into, { loops, line }) => { if (loops) into.fills.push(loops); else into.lines.push(line); };
  for (const { parts, rows } of changes) {
    for (const part of parts) put(states[part.state], part);
    for (const { state, row } of rows) states[state].texts.push(row);
  }
  for (const { parts, rows } of asBefore) {
    for (const part of parts) if (part.state === "new") put(states.kept, part);
    for (const { state, row } of rows) if (state === "new") states.kept.texts.push(row);
  }
  return states;
}

function inMaterials(states, walls, colours) {
  states.new.materials = colours.map(({ layers }) => {
    const own = walls.filter(({ layer }) => layers.includes(layer)).map(({ loops }) => loops);
    if (!own.length || !states.new.fills.length) return { fills: [] };
    const { kept, gone } = overlaid(states.new.fills, own);
    states.new.fills = gone;
    return { fills: kept };
  });
  states.new.materials.forEach((material, index) => { material.colour = colours[index].colour; });
}

/** Only what there is to say: a note about nothing would hide the others. */
function notesOf(notes, was, is) {
  const isEmpty = (value) => !value || (typeof value === "object" && Object.values(value).every(isEmpty));
  const all = { ...notes, twinNotCompared: { before: Boolean(was.twinUnread), after: Boolean(is.twinUnread) } };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => !isEmpty(value)));
}

export default async function () {
  const paths = await Promise.all(["before", "after"].map(async (state) => { const path = `/workspace/sample-${state}.dxf`; await writeFile(path, sampleDxf(state)); return path; }));
  const { changes, files } = await planRevision({ before: { file: paths[0] }, after: { file: paths[1] }, title: "Planwechsel Erdgeschoß", write: "/workspace/Planwechsel Erdgeschoß", layers: { gone: LAYERS.gone } });
  return { changes: changes.map(({ number, title, detail }) => [number, title, detail]), files };
}
$f_6739fbc6$, 'UTF8'), 7905, '6739fbc6a0ae70e8dcb80d862faa557000bc9ee53a03c33650a6a5f7ce2a9aec', true),
  ('scripts/read-dxf.js', convert_to($f_1d1e33f3$import { arcPoints, boxOf, minus } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { sampleDxf } from "/workspace/skills/plan-revision/scripts/sample-plans.js";

const METRES = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 };
const LIKELY = [1, 0.01, 0.001];
const WRITING = [0.06, 0.8];
const BUILDING = [4, 250];
const DEEPEST = 12;
const DRAWN_ELSEWHERE = new Set(["ATTDEF", "VIEWPORT", "POINT", "WIPEOUT", "XLINE", "RAY", "SEQEND", "VERTEX"]);
const SPLINE_STEPS = 8;

/**
 * A DXF file as lines, areas and texts in metres: { lines, fills, texts, dimensions, layers, unread, hidden, unit, guessed }.
 * `metres` says how long one unit of the file is, for a file that does not say so itself.
 */
export function readDxf(bytes, { metres } = {}) {
  const pairs = pairsOf(bytes);
  const { header, layers, blocks, entities, paper } = sectionsOf(pairs);
  if (!entities.length) throw new Error(paper ? "This DXF has its drawing on a layout and nothing in model space. Export it again as model space." : "This DXF holds no drawing.");
  const plan = { lines: [], fills: [], texts: [], dimensions: [], layers: new Map(), unread: {}, hidden: new Set() };
  draw(entities, { plan, layers, blocks, move: (point) => point, turn: 0, size: 1, layer: null, group: null, depth: 0 });
  const guessed = !metres && !METRES[header.get("$INSUNITS")];
  const unit = metres ?? METRES[header.get("$INSUNITS")] ?? guessUnit(plan);
  scale(plan, unit);
  return { ...plan, hidden: [...plan.hidden], unit, guessed };
}

function pairsOf(bytes) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 22));
  if (/^AC10\d\d/.test(head)) throw new Error("This is a DWG file, and only DXF can be read here. In Archicad: File > Save as > DXF; in AutoCAD: SAVEAS > DXF. Both hold the same drawing.");
  if (head.startsWith("AutoCAD Binary DXF")) throw new Error("This is a binary DXF. Save it as a DXF in text form (ASCII).");
  const latin = new TextDecoder("windows-1252").decode(bytes);
  const version = /\$ACADVER\s+1\s+AC(\d+)/.exec(latin.slice(0, 20000))?.[1] ?? "0";
  const text = Number(version) >= 1021 ? new TextDecoder("utf-8").decode(bytes) : latin;
  const rows = text.split(/\r\n|\n|\r/);
  const pairs = [];
  for (let at = 0; at + 1 < rows.length; at += 2) {
    const code = Number.parseInt(rows[at], 10);
    if (Number.isNaN(code)) throw new Error(`This DXF is damaged at line ${at + 1}.`);
    if (code !== 999) pairs.push([code, rows[at + 1]]);
  }
  return pairs;
}

const number = (value) => Number.parseFloat(value) || 0;

function sectionsOf(pairs) {
  const [header, layers, blocks] = [new Map(), new Map(), new Map()];
  let [entities, paper, section, block] = [[], 0, "", null];
  const records = [];
  let record = null;
  for (const pair of pairs) {
    if (pair[0] === 0) { record = { type: pair[1].trim().toUpperCase(), pairs: [] }; records.push(record); }
    else record?.pairs.push(pair);
  }
  let owner = null;
  for (const one of records) {
    if (one.type === "SECTION") {
      section = one.pairs.find(([code]) => code === 2)?.[1].trim() ?? "";
      if (section === "HEADER") for (let at = 0; at + 1 < one.pairs.length; at += 1) if (one.pairs[at][0] === 9) header.set(one.pairs[at][1].trim(), number(one.pairs[at + 1][1]));
      continue;
    }
    if (one.type === "ENDSEC") { section = ""; continue; }
    if (section === "TABLES" && one.type === "LAYER") {
      const [name, flags, colour] = [2, 70, 62].map((code) => one.pairs.find((pair) => pair[0] === code)?.[1]);
      if (name) layers.set(plain(name.trim()), { off: number(colour) < 0, frozen: Boolean(number(flags) & 1) });
    }
    if (section !== "BLOCKS" && section !== "ENTITIES") continue;
    if (one.type === "BLOCK") { block = { name: value(one, 2) ?? "", base: [real(one, 10), real(one, 20)], entities: [], external: Boolean(real(one, 70) & 4) }; blocks.set(block.name, block); owner = null; continue; }
    if (one.type === "ENDBLK") { block = null; continue; }
    if (one.type === "VERTEX" || one.type === "ATTRIB") { owner?.parts.push(one); continue; }
    if (one.type === "SEQEND") { owner = null; continue; }
    const entity = { ...one, parts: [] };
    owner = one.type === "POLYLINE" || (one.type === "INSERT" && real(one, 66)) ? entity : null;
    if (section === "BLOCKS") block?.entities.push(entity);
    else if (real(one, 67)) paper += 1;
    else entities.push(entity);
  }
  return { header, layers, blocks, entities, paper };
}

const value = (entity, code) => entity.pairs.find((pair) => pair[0] === code)?.[1];
const named = (entity) => { const given = value(entity, 8); return given === undefined ? undefined : plain(given.trim()); };
const real = (entity, code, otherwise = 0) => { const found = value(entity, code); return found === undefined ? otherwise : number(found); };
const at = (entity, code) => [real(entity, code), real(entity, code + 10)];
const radians = (degrees) => (degrees * Math.PI) / 180;

function draw(entities, scene) {
  const { plan, layers, blocks } = scene;
  for (const entity of entities) {
    const own = named(entity) ?? "0";
    const layer = own === "0" && scene.layer ? scene.layer : own;
    const state = layers.get(own);
    if (real(entity, 60)) continue;
    if (state?.off || state?.frozen) { plan.hidden.add(own); continue; }
    const mirrored = real(entity, 230, 1) < 0;
    const move = mirrored ? ([x, y]) => scene.move([-x, y]) : scene.move;
    const here = { ...scene, layer, move };
    if (entity.type === "INSERT") insert(entity, here, blocks);
    else if (entity.type === "DIMENSION" || entity.type === "ARC_DIMENSION") dimension(entity, here, blocks);
    else if (entity.type === "HATCH") hatch(entity, here);
    else if (entity.type === "TEXT" || entity.type === "ATTRIB") text(entity, here);
    else if (entity.type === "MTEXT") paragraph(entity, here);
    else {
      const paths = pathsOf(entity);
      if (paths) for (const path of paths) line(path, here);
      else if (!DRAWN_ELSEWHERE.has(entity.type)) plan.unread[entity.type] = (plan.unread[entity.type] ?? 0) + 1;
    }
  }
}

const noted = (plan, layer) => plan.layers.set(layer, (plan.layers.get(layer) ?? 0) + 1);

function line(path, { plan, layer, move, group }) {
  const points = path.map(move);
  noted(plan, layer);
  for (let index = 1; index < points.length; index += 1) plan.lines.push({ a: points[index - 1], b: points[index], layer, group });
}

/** An arc given by its two ends and the bulge of a polyline. */
function bulged(from, to, bulge) {
  if (!bulge) return [from, to];
  const [dx, dy] = minus(to, from);
  const rise = (1 - bulge * bulge) / (4 * bulge);
  const centre = [(from[0] + to[0]) / 2 - dy * rise, (from[1] + to[1]) / 2 + dx * rise];
  const radius = Math.hypot(from[0] - centre[0], from[1] - centre[1]);
  return arcPoints(centre, [radius, 0], [0, radius], Math.atan2(from[1] - centre[1], from[0] - centre[0]), 4 * Math.atan(bulge));
}

function polyline(corners, closed) {
  if (!corners.length) return [];
  const path = [corners[0].at];
  const last = closed ? corners.length : corners.length - 1;
  for (let index = 0; index < last; index += 1) path.push(...bulged(corners[index].at, corners[(index + 1) % corners.length].at, corners[index].bulge).slice(1));
  return path;
}

const turnTo = (from, to) => { const turn = (to - from) % (2 * Math.PI); return turn <= 1e-9 ? turn + 2 * Math.PI : turn; };

function pathsOf(entity) {
  switch (entity.type) {
    case "LINE": return [[at(entity, 10), at(entity, 11)]];
    case "LWPOLYLINE": {
      const corners = [];
      for (const [code, given] of entity.pairs) {
        if (code === 10) corners.push({ at: [number(given), 0], bulge: 0 });
        else if (code === 20 && corners.length) corners.at(-1).at[1] = number(given);
        else if (code === 42 && corners.length) corners.at(-1).bulge = number(given);
      }
      return [polyline(corners, real(entity, 70) & 1)];
    }
    case "POLYLINE": {
      if (real(entity, 70) & 80) return null;
      return [polyline(entity.parts.filter((one) => !(real(one, 70) & 16)).map((one) => ({ at: at(one, 10), bulge: real(one, 42) })), real(entity, 70) & 1)];
    }
    case "CIRCLE": { const radius = real(entity, 40); return [arcPoints(at(entity, 10), [radius, 0], [0, radius], 0, 2 * Math.PI)]; }
    case "ARC": {
      const [radius, from, to] = [real(entity, 40), radians(real(entity, 50)), radians(real(entity, 51))];
      return [arcPoints(at(entity, 10), [radius, 0], [0, radius], from, turnTo(from, to))];
    }
    case "ELLIPSE": {
      const [long, ratio, from, to] = [at(entity, 11), real(entity, 40, 1), real(entity, 41), real(entity, 42, 2 * Math.PI)];
      return [arcPoints(at(entity, 10), long, [-long[1] * ratio, long[0] * ratio], from, turnTo(from, to))];
    }
    case "SPLINE": {
      const all = (code) => entity.pairs.filter((pair) => pair[0] === code).map((pair) => number(pair[1]));
      const points = (code) => { const ys = all(code + 10); return all(code).map((x, index) => [x, ys[index]]); };
      const [control, fit] = [points(10), points(11)];
      return [control.length ? splinePoints(real(entity, 71, 3), all(40), control, all(41)) : fit];
    }
    case "SOLID": case "TRACE": case "3DFACE": {
      const [a, b, c, d] = [10, 11, 12, 13].map((code) => at(entity, code));
      return [entity.type === "3DFACE" ? [a, b, c, d, a] : [a, b, d, c, a]];
    }
    case "LEADER": { const ys = entity.pairs.filter(([code]) => code === 20); return [entity.pairs.filter(([code]) => code === 10).map(([, x], index) => [number(x), number(ys[index]?.[1])])]; }
    default: return null;
  }
}

function splinePoints(degree, knots, control, weights) {
  const [first, last] = [knots[degree], knots[control.length]];
  if (first === undefined || last === undefined || last <= first) return control;
  const count = Math.max(2, (control.length - degree) * SPLINE_STEPS);
  return Array.from({ length: count + 1 }, (_, index) => {
    const place = first + ((last - first) * index) / count;
    let span = degree;
    while (span < control.length - 1 && place >= knots[span + 1]) span += 1;
    const held = Array.from({ length: degree + 1 }, (__, step) => { const from = span - degree + step; const weight = weights[from] ?? 1; return [control[from][0] * weight, control[from][1] * weight, weight]; });
    for (let round = 1; round <= degree; round += 1) for (let step = degree; step >= round; step -= 1) {
      const from = span - degree + step;
      const width = knots[from + degree - round + 1] - knots[from];
      const share = width ? (place - knots[from]) / width : 0;
      held[step] = held[step].map((one, axis) => held[step - 1][axis] * (1 - share) + one * share);
    }
    const [x, y, weight] = held[degree];
    return [x / weight, y / weight];
  });
}

function insert(entity, scene, blocks) {
  const { plan, move, layer, depth } = scene;
  const block = blocks.get(value(entity, 2) ?? "");
  const group = scene.group ?? `${value(entity, 5) ?? ""}@${plan.lines.length}+${plan.texts.length}`;
  if (!block || block.external || depth >= DEEPEST) plan.unread[block?.external ? "XREF" : "INSERT"] = (plan.unread[block?.external ? "XREF" : "INSERT"] ?? 0) + 1;
  else {
    const [place, wide, high, turn] = [at(entity, 10), real(entity, 41, 1), real(entity, 42, 1), radians(real(entity, 50))];
    const [columns, rows, stepX, stepY] = [real(entity, 70, 1) || 1, real(entity, 71, 1) || 1, real(entity, 44), real(entity, 45)];
    for (let column = 0; column < columns; column += 1) for (let row = 0; row < rows; row += 1) {
      const inner = ([x, y]) => {
        const [dx, dy] = [(x - block.base[0]) * wide + column * stepX, (y - block.base[1]) * high + row * stepY];
        return move([place[0] + dx * Math.cos(turn) - dy * Math.sin(turn), place[1] + dx * Math.sin(turn) + dy * Math.cos(turn)]);
      };
      draw(block.entities, { ...scene, move: inner, turn: scene.turn + turn, size: scene.size * Math.abs(high), layer, group, depth: depth + 1 });
    }
  }
  for (const part of entity.parts) if (part.type === "ATTRIB" && !(real(part, 70) & 1)) text(part, { ...scene, layer: named(part) ?? layer, group });
}

function dimension(entity, scene, blocks) {
  const inner = { lines: [], fills: [], texts: [], layers: scene.plan.layers, unread: {}, hidden: scene.plan.hidden };
  const block = blocks.get(value(entity, 2) ?? "");
  if (block) draw(block.entities, { ...scene, plan: inner, depth: scene.depth + 1 });
  if (!inner.lines.length) { scene.plan.unread.DIMENSION = (scene.plan.unread.DIMENSION ?? 0) + 1; return; }
  noted(scene.plan, scene.layer);
  const measured = [13, 14].filter((code) => value(entity, code) !== undefined).map((code) => scene.move(at(entity, code)));
  scene.plan.dimensions.push({ layer: scene.layer, lines: inner.lines, texts: inner.texts, measured });
}

function hatch(entity, { plan, layer, move }) {
  const { pairs } = entity;
  let place = pairs.findIndex(([code]) => code === 91);
  if (place < 0) return;
  const next = () => pairs[place++] ?? [-1, "0"];
  const take = (code) => { while (place < pairs.length && pairs[place][0] !== code) place += 1; return number(next()[1]); };
  const loops = [];
  for (let left = take(91); left > 0; left -= 1) {
    const flags = take(92);
    let loop = [];
    if (flags & 2) {
      const curved = take(72);
      const closed = take(73);
      const corners = Array.from({ length: take(93) }, () => ({ at: [take(10), take(20)], bulge: curved && pairs[place]?.[0] === 42 ? number(next()[1]) : 0 }));
      loop = polyline(corners, closed || true);
    } else for (let edges = take(93); edges > 0; edges -= 1) {
      const kind = take(72);
      let part = [];
      if (kind === 1) part = [[take(10), take(20)], [take(11), take(21)]];
      else if (kind === 2 || kind === 3) {
        const centre = [take(10), take(20)];
        const long = kind === 3 ? [take(11), take(21)] : null;
        const size = take(40);
        const [from, to, forward] = [radians(take(50)), radians(take(51)), take(73)];
        const axis = long ?? [size, 0];
        const other = long ? [-long[1] * size, long[0] * size] : [0, size];
        part = arcPoints(centre, axis, forward ? other : [-other[0], -other[1]], from, turnTo(from, to));
      } else {
        const degree = take(94);
        take(73); take(74);
        const [knotCount, controlCount] = [take(95), take(96)];
        const knots = Array.from({ length: knotCount }, () => take(40));
        const weights = [];
        const control = Array.from({ length: controlCount }, () => { const point = [take(10), take(20)]; if (pairs[place]?.[0] === 42) weights.push(number(next()[1])); return point; });
        part = splinePoints(degree, knots, control, weights);
      }
      loop.push(...(loop.length ? part.slice(1) : part));
    }
    const moved = loop.map(move);
    if (moved.length > 2) loops.push(Math.hypot(...minus(moved[0], moved.at(-1))) < 1e-9 ? moved.slice(0, -1) : moved);
  }
  noted(plan, layer);
  if (loops.length) plan.fills.push({ loops, layer, solid: real(entity, 70) === 1 });
}

const SIGNS = { c: "Ø", d: "°", p: "±" };
const plain = (raw) => raw.replace(/%%([cdp])/gi, (_, sign) => SIGNS[sign.toLowerCase()]).replace(/%%[uok]/gi, "").replace(/\\U\+([0-9A-F]{4})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));

function put(raw, place, height, angle, anchor, { plan, layer, move, turn, size, group }) {
  const words = plain(raw).trim();
  if (!words) return;
  noted(plan, layer);
  plan.texts.push({ text: words, at: move(place), height: height * size, angle: angle + turn, anchor, layer, group });
}

function text(entity, scene) {
  const [across, up] = [real(entity, 72), real(entity, entity.type === "ATTRIB" ? 74 : 73)];
  const aligned = (across || up) && value(entity, 11) !== undefined && across !== 3 && across !== 5;
  put(value(entity, 1) ?? "", at(entity, aligned ? 11 : 10), real(entity, 40, 1), radians(real(entity, 50)), aligned ? [across === 1 || across === 4 ? 0.5 : across === 2 ? 1 : 0, up === 3 ? 1 : up === 2 || across === 4 ? 0.5 : 0] : [0, 0], scene);
}

/** The lines of a paragraph, each as a text of its own, without the codes that set its look. */
function paragraph(entity, scene) {
  const raw = entity.pairs.filter(([code]) => code === 3 || code === 1).map(([, part]) => part).join("");
  const rows = raw.replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, "$1$2").replace(/\\[ACFHQTWfp][^;\\{}]*;/g, "").replace(/\\~/g, " ").replace(/\\[LlOoKk]/g, "").replace(/(?<!\\)[{}]/g, "").replace(/\\([{}])/g, "$1").split(/\\P|\n/);
  const [height, angle] = [real(entity, 40, 1), value(entity, 11) === undefined ? radians(real(entity, 50)) : Math.atan2(real(entity, 21), real(entity, 11))];
  const [spot, step] = [real(entity, 71, 1) - 1, height * 1.6 * real(entity, 44, 1)];
  const drop = [0, ((rows.length - 1) * step) / 2, (rows.length - 1) * step][Math.floor(spot / 3)] ?? 0;
  const place = at(entity, 10);
  const group = scene.group ?? `M${value(entity, 5) ?? ""}@${scene.plan.texts.length}`;
  rows.forEach((row, index) => {
    const down = index * step - drop;
    put(row.trim(), [place[0] + down * Math.sin(angle), place[1] - down * Math.cos(angle)], height, angle, [[0, 0.5, 1][spot % 3], [1, 0.5, 0][Math.floor(spot / 3)] ?? 0], { ...scene, group });
  });
}

/** Writing on a plan is a hand high at most, whatever the unit; without any, the size of a building has to do. */
function guessUnit({ lines, texts }) {
  const heights = texts.map(({ height }) => height).sort((one, other) => one - other);
  const middle = heights[Math.floor(heights.length / 2)];
  const box = boxOf(lines.flatMap(({ a, b }) => [a, b]));
  const [size, [least, most]] = middle ? [middle, WRITING] : [Math.max(box[2] - box[0], box[3] - box[1]), BUILDING];
  return LIKELY.find((unit) => size * unit >= least && size * unit <= most) ?? 1;
}

function scale(plan, unit) {
  const point = ([x, y]) => [x * unit, y * unit];
  const lines = (list) => { for (const one of list) { one.a = point(one.a); one.b = point(one.b); } };
  const texts = (list) => { for (const one of list) { one.at = point(one.at); one.height *= unit; } };
  lines(plan.lines);
  texts(plan.texts);
  for (const fill of plan.fills) fill.loops = fill.loops.map((loop) => loop.map(point));
  for (const one of plan.dimensions) { lines(one.lines); texts(one.texts); one.measured = one.measured.map(point); }
}

export default async function () {
  const { lines, fills, texts, unit } = readDxf(new TextEncoder().encode(sampleDxf("before")));
  return { lines: lines.length, fills: fills.length, texts: texts.map(({ text }) => text), unit };
}
$f_1d1e33f3$, 'UTF8'), 18678, '1d1e33f32d464759d3fe34a1be26a8154af502579021c776734d5cea36c378ff', true),
  ('scripts/read-model.js', convert_to($f_51d53b51$import { areaOf, boxOf, distance, overlaid, sidesOf } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { sampleModel } from "/workspace/skills/model-stamps/scripts/sample-model.js";

const CUT = 1;
const BATCH = 500;
const SOLIDS = 50;
const MOST_SOLIDS = 1500;
const FLOOR_PLAN = [{ databaseId: { guid: "d5d16dd4-093f-4674-895d-410d634d8c7e" } }];
const VISIBLE = ["IsVisibleByLayer", "IsVisibleByRenovation"];
const LAYERS = [[/^(Ifc)?(Curtain)?Wall|^(Ifc)?Column/, "wall"], [/^(Ifc)?Door/, "door"], [/^(Ifc)?Window/, "window"]];
const layerOf = (type) => LAYERS.find(([pattern]) => pattern.test(type))?.[1];
const STEPS = 65535;
const WELD = 0.002;
const GAP = 0.01;

/**
 * The outlines a solid has at a height. A filed model keeps its corners on a grid of a few tenths of a millimetre and the triangles
 * of a cut wall do not share all of them, so ends that close are one point. Null where the solid stays open.
 */
export function cutAt({ vertices, polygons }, height) {
  const nodes = [];
  const cells = new Map();
  const nodeOf = (point) => {
    const [column, row] = point.map((one) => Math.floor(one / WELD));
    for (let x = column - 1; x <= column + 1; x += 1) for (let y = row - 1; y <= row + 1; y += 1) for (const node of cells.get(`${x} ${y}`) ?? []) if (distance(nodes[node].at, point) <= WELD) return node;
    nodes.push({ at: point, next: [] });
    cells.set(`${column} ${row}`, [...(cells.get(`${column} ${row}`) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  for (const { vertexIds, holes = [] } of polygons) {
    const crossings = [vertexIds, ...holes.map((hole) => hole.vertexIds ?? hole)].flatMap(sidesOf).flatMap(([from, to]) => {
      const [a, b] = [vertices[from], vertices[to]];
      if (a.z > height === b.z > height) return [];
      const part = (height - a.z) / (b.z - a.z);
      return [[a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part]];
    }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const [from, to] = [nodeOf(crossings[index]), nodeOf(crossings[index + 1])];
      if (from !== to) { nodes[from].next.push(to); nodes[to].next.push(from); }
    }
  }
  const open = new Set(nodes.keys().filter((node) => nodes[node].next.length % 2));
  for (const node of open) {
    const [near] = [...open].filter((other) => other !== node).map((other) => ({ other, apart: distance(nodes[node].at, nodes[other].at) })).sort((a, b) => a.apart - b.apart);
    if (!near || near.apart > GAP) return null;
    nodes[node].next.push(near.other); nodes[near.other].next.push(node);
    open.delete(node); open.delete(near.other);
  }
  const outlines = [];
  for (const start of nodes.keys()) while (nodes[start].next.length) {
    const outline = [];
    for (let at = start; nodes[at].next.length; ) {
      const to = nodes[at].next.pop();
      nodes[to].next.splice(nodes[to].next.indexOf(at), 1);
      outline.push(nodes[to].at);
      at = to;
    }
    if (outline.length > 2) outlines.push(outline);
  }
  return outlines;
}

/** The layers of a wall come one by one and open where they touch, so an element whose pieces do not close alone is cut as a whole. */
function cutsOf(bodies, height) {
  const alone = bodies.map((body) => cutAt(body, height));
  if (alone.every(Boolean)) return alone;
  const vertices = bodies.flatMap((body) => body.vertices);
  let first = 0;
  const polygons = bodies.flatMap((body) => { const start = first; first += body.vertices.length; return body.polygons.map(({ vertexIds, holes = [] }) => ({ vertexIds: vertexIds.map((id) => id + start), holes: holes.map((hole) => (hole.vertexIds ?? hole).map((id) => id + start)) })); });
  const whole = cutAt({ vertices, polygons }, height);
  return whole ? [whole] : null;
}

/** `cuts`: { layer, bodies }, one for each element; `rooms`: { name, number, area, at }. A body is { vertices: [{ x, y, z }], polygons: [{ vertexIds, holes }] }, z up. */
function planOf(cuts, height, rooms, left) {
  const plan = { lines: [], fills: [], texts: [], dimensions: [], layers: new Map(), unread: {}, hidden: [], unit: 1, guessed: false, left };
  const walls = [];
  for (const [index, { layer, bodies }] of cuts.entries()) {
    const pieces = cutsOf(bodies, height);
    if (!pieces) { plan.unread[`${layer} that is no closed solid`] = (plan.unread[`${layer} that is no closed solid`] ?? 0) + 1; continue; }
    for (const outlines of pieces.filter(({ length }) => length)) {
      plan.layers.set(layer, (plan.layers.get(layer) ?? 0) + 1);
      if (layer === "wall") walls.push(outlines);
      else for (const outline of outlines) for (const [a, b] of sidesOf(outline)) plan.lines.push({ a, b, layer, group: `element${index}` });
    }
  }
  plan.fills = overlaid(walls, []).gone.map((loops) => ({ loops, layer: "wall", solid: true }));
  for (const { loops } of plan.fills) for (const loop of loops) for (const [a, b] of sidesOf(loop)) plan.lines.push({ a, b, layer: "wall", group: null });
  rooms.forEach(({ name, number, area, at }, index) => {
    const rows = [number, name, area && `${area.toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`].filter(Boolean);
    rows.forEach((text, row) => plan.texts.push({ text, at: [at[0], at[1] - row * 0.3], height: 0.18, angle: 0, anchor: [0.5, 0], layer: "room", group: `room${index}` }));
  });
  if (!plan.fills.length) throw new Error("No wall is cut one metre above this story. Is it the right story?");
  return plan;
}

/**
 * A story of a filed model from the parts bim-model-shape-get answers. `storey` is its name; `rooms` are the rows of the room
 * schedule of bim-model-query (`op: schedule`), for the stamps.
 */
export async function readFiledModel(parts, { storey, rooms = [], cut = CUT }) {
  const opened = await Promise.all(parts.map(opening));
  const { storeys, parts: count, leftOut } = opened[0].header;
  if (opened.length !== count) throw new Error(`This model has ${count} parts, and ${opened.length} came in. Ask bim-model-shape-get for each.`);
  const floor = storeys.find(({ name }) => name === storey)?.floor;
  if (floor === undefined) throw new Error(`There is no story ${storey}. The model has ${storeys.map(({ name }) => name).join(", ")}.`);
  const height = floor + cut;
  const [cuts, left, spots] = [new Map(), {}, new Map()];
  for (const { header, corners, triangles } of opened) {
    const bodies = header.elements.map(() => []);
    for (let at = 0; at < triangles.length; at += 3) bodies[corners[triangles[at] * 4 + 3]].push(at);
    header.elements.forEach(({ ifcType, globalId, storey: own, box }, slot) => {
      if (ifcType === "IfcSpace" && globalId && own === storey) spots.set(globalId, [(box[0] + box[3]) / 2, -(box[2] + box[5]) / 2]);
      const layer = layerOf(ifcType);
      if (!layer) { if (own === storey && ifcType !== "IfcSpace") left[ifcType] = (left[ifcType] ?? 0) + 1; return; }
      if (box[1] > height + 0.02 || box[4] < height - 0.02) return;
      const [vertices, known] = [[], new Map()];
      const corner = (index) => {
        if (!known.has(index)) {
          const [x, y, z] = [0, 1, 2].map((axis) => header.box[axis] + (corners[index * 4 + axis] / STEPS) * (header.box[axis + 3] - header.box[axis]));
          known.set(index, vertices.push({ x, y: -z, z: y }) - 1);
        }
        return known.get(index);
      };
      const polygons = bodies[slot].map((at) => ({ vertexIds: [0, 1, 2].map((step) => corner(triangles[at + step])) }));
      const element = globalId ?? cuts.size;
      cuts.set(element, { layer, bodies: [...(cuts.get(element)?.bodies ?? []), { vertices, polygons }] });
    });
  }
  const named = rooms.filter(({ globalId }) => spots.has(globalId)).map(({ globalId, name, netFloorArea, grossFloorArea }) => ({ at: spots.get(globalId), name, area: netFloorArea ?? grossFloorArea }));
  return { ...planOf([...cuts.values()], height, named, left), leftOut };
}

async function opening(bytes) {
  const buffer = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 1) throw new Error("This model shape is of another format.");
  const length = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)));
  const triangles = 8 + length + header.vertices * 8;
  return { header, corners: new Uint16Array(buffer, 8 + length, header.vertices * 4), triangles: new Uint32Array(buffer, triangles, header.indices) };
}

/** A story of the model open in Archicad. `read` as in the skill model-stamps, `story` the index of the story. */
export async function readOpenModel(read, { story, cut = CUT }) {
  const call = async (name, args) => (await read({ view: "call", name, arguments: args })).answer;
  const { stories } = await call("project_get_stories", {});
  const level = stories.find(({ index }) => index === story)?.level;
  if (level === undefined) throw new Error(`There is no story ${story}. The model has ${stories.map(({ index, name }) => `${index} (${name})`).join(", ")}.`);
  const height = level + cut;
  const rows = [];
  for (let total = 1; rows.length < total; ) {
    const page = await call("elements_get_element_table", { columns: [{ field: "ElementType" }], databases: FLOOR_PLAN, filter: { types: ["Wall", "CurtainWall", "Column", "Door", "Window", "Zone"] }, filters: VISIBLE, offset: rows.length, limit: 5000 });
    total = page.rows.length ? page.totalRowCount : 0;
    rows.push(...page.rows.map(([guid]) => guid));
  }
  const ids = (guids) => guids.map((guid) => ({ elementId: { guid } }));
  const elements = [];
  for (let start = 0; start < rows.length; start += BATCH) {
    const guids = rows.slice(start, start + BATCH);
    const { detailsOfElements } = await call("elements_get_details_of_elements", { elements: ids(guids) });
    detailsOfElements.forEach((one, index) => elements.push({ ...one, guid: guids[index] }));
  }
  const levels = new Map(stories.map(({ index, level: at }) => [index, at]));
  const reaches = ({ type, floorIndex, details }) => {
    if (type === "Door" || type === "Window" || type === "CurtainWall") return floorIndex === story;
    const bottom = (levels.get(floorIndex) ?? 0) + (details.bottomOffset ?? 0);
    return bottom <= height && bottom + (details.height ?? Infinity) > height;
  };
  const solid = elements.filter((one) => one.type !== "Zone" && reaches(one));
  if (solid.length > MOST_SOLIDS) throw new Error(`This story has ${solid.length} walls, columns and openings, more than one run can read. Save it from Archicad as DXF and compare that.`);
  const cuts = [];
  for (let start = 0; start < solid.length; start += SOLIDS) {
    const part = solid.slice(start, start + SOLIDS);
    const input = { view: "call", name: "elements_get3_d_geometry_of_elements", arguments: { elements: ids(part.map(({ guid }) => guid)) } };
    const solids = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      solids.push(...page.answer.geometries3D);
      if (!page.nextPageToken) break;
    }
    if (solids.length !== part.length) throw new Error(`Archicad gave the solids of ${solids.length} of ${part.length} elements. A plan without the others would show changes that are none.`);
    solids.forEach(({ bodies = [] }, index) => { if (bodies.length) cuts.push({ layer: layerOf(part[index].type), bodies }); });
  }
  const zones = elements.filter(({ type, floorIndex }) => type === "Zone" && floorIndex === story);
  const areas = zones.length ? (await call("elements_get_quantities_of_elements", { elements: ids(zones.map(({ guid }) => guid)) })).quantitiesOfElements : [];
  const rooms = zones.map(({ details }, index) => {
    const outline = details.polygonOutline.map(({ x, y }) => [x, y]);
    const [left, low, right, high] = boxOf(outline);
    return { name: details.name, number: details.numberStr, area: areas[index]?.quantities?.netArea ?? Math.abs(areaOf(outline)), at: details.stampPosition ? [details.stampPosition.x, details.stampPosition.y] : [(left + right) / 2, (low + high) / 2] };
  });
  return planOf(cuts, height, rooms, {});
}

export default async function () {
  const [low, high] = [0, 2.8];
  const walls = [[0, 0, 6, 0.3], [5.7, 0.3, 6, 4], [0, 3.7, 5.7, 4], [0, 0.3, 0.3, 3.7]].map(([x1, y1, x2, y2], index) => {
    const corners = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
    const vertices = [low, high].flatMap((z) => corners.map(([x, y]) => ({ x, y, z })));
    const polygons = [[3, 2, 1, 0], [4, 5, 6, 7], ...[0, 1, 2, 3].map((from) => [from, (from + 1) % 4, 4 + ((from + 1) % 4), 4 + from])].map((vertexIds) => ({ vertexIds }));
    return { guid: `wall${index}`, type: "Wall", id: "", bodies: [{ vertices, polygons }], details: { height: high, bottomOffset: 0 } };
  });
  const { fills, lines } = await readOpenModel(sampleModel(walls), { story: 0 });
  return { fills: fills.length, lines: lines.length };
}
$f_51d53b51$, 'UTF8'), 13077, '51d53b511b0720777754f58cc8c05b1966d6c4b252dfc548f2d1737abf6c924a', true),
  ('scripts/read-pdf.js', convert_to($f_c47f26dd$import { getDocumentProxy, getResolvedPDFJS } from "unpdf";
import { PDFDocument, rgb } from "pdf-lib";
import { boxOf, thicknessOf } from "/workspace/skills/plan-revision/scripts/geometry.js";

const POINT = 0.0254 / 72;
const PARTS = 18;
const WALL = [0.03, 0.8];
const LETTER = 0.2;
const PAINTS = { stroke: "line", closeStroke: "line", fill: "area", eoFill: "area", fillStroke: "both", eoFillStroke: "both", closeFillStroke: "both", closeEOFillStroke: "both" };
const FEW = 20;

const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

/**
 * A page of a PDF that was plotted from CAD as lines, areas and texts in metres, like readDxf. A PDF names no layers.
 * `scale` is the 100 of 1:100; without it the scale printed on the sheet counts.
 */
export async function readPdf(bytes, { page: number = 1, scale } = {}) {
  const document = await getDocumentProxy(new Uint8Array(bytes));
  if (number > document.numPages) throw new Error(`This PDF has ${document.numPages} pages, and page ${number} was asked for.`);
  const page = await document.getPage(number);
  const items = (await page.getTextContent()).items.filter(({ str }) => str?.trim());
  const printed = [...new Set(items.flatMap(({ str }) => [...str.matchAll(/\b1\s?:\s?(\d{2,4})\b/g)].map((match) => Number(match[1]))))];
  if (!scale && printed.length !== 1) throw new Error(printed.length ? `The sheet names several scales (${printed.map((one) => `1:${one}`).join(", ")}). Say with \`scale\` which one the plan has.` : "The sheet names no scale. Say it with `scale`, such as 100 for 1:100.");
  const metres = POINT * (scale ?? printed[0]) * (page.userUnit ?? 1);

  const plan = { lines: [], fills: [], texts: [], dimensions: [], layers: new Map(), unread: {}, hidden: [], unit: metres, guessed: false, scale: scale ?? printed[0] };
  const { OPS } = await getResolvedPDFJS();
  const names = new Map(Object.entries(OPS).map(([name, code]) => [code, name]));
  const { fnArray, argsArray } = await page.getOperatorList();
  let [matrix, colour] = [[1, 0, 0, 1, 0, 0], "#000000"];
  const kept = [];
  fnArray.forEach((code, index) => {
    const [name, args] = [names.get(code), argsArray[index]];
    if (name === "save") kept.push([matrix, colour]);
    else if (name === "restore" || name === "paintFormXObjectEnd") [matrix, colour] = kept.pop() ?? [matrix, colour];
    else if (name === "transform") matrix = times(matrix, args);
    else if (name === "paintFormXObjectBegin") { kept.push([matrix, colour]); if (args[0]) matrix = times(matrix, args[0]); }
    else if (name === "setFillRGBColor") [colour] = args;
    else if (name === "setFillColorN") colour = "pattern";
    else if (name.startsWith("paintImage") || name === "paintInlineImageXObject") plan.unread.IMAGE = (plan.unread.IMAGE ?? 0) + 1;
    else if (name === "constructPath") path(plan, PAINTS[names.get(args[0])], args[1]?.[0], matrix, metres, colour);
  });
  for (const { str, transform: [a, b, , , x, y], height } of items) plan.texts.push({ text: str.trim(), at: [x * metres, y * metres], height: (height || Math.hypot(a, b)) * metres * 0.72, angle: Math.atan2(b, a), anchor: [0, 0], layer: "", group: null });
  if (plan.lines.length + plan.fills.length < FEW) throw new Error(plan.unread.IMAGE ? "This page is a scan: a picture without lines that could be compared. Ask for the plan as DXF, or as a PDF plotted from CAD." : "This page holds hardly any lines. Is it the page with the plan?");
  return plan;
}

function path(plan, paint, data, matrix, metres, colour) {
  if (!paint || !data) return;
  const point = (x, y) => [(matrix[0] * x + matrix[2] * y + matrix[4]) * metres, (matrix[1] * x + matrix[3] * y + matrix[5]) * metres];
  const loops = [];
  let loop = null;
  for (let at = 0; at < data.length; ) {
    const kind = data[at];
    if (kind === 0) { loop = [point(data[at + 1], data[at + 2])]; loops.push(loop); at += 3; }
    else if (kind === 1) { loop.push(point(data[at + 1], data[at + 2])); at += 3; }
    else if (kind === 2 || kind === 3) {
      const count = kind === 2 ? 3 : 2;
      const ends = [loop.at(-1), ...Array.from({ length: count }, (_, step) => point(data[at + 1 + 2 * step], data[at + 2 + 2 * step]))];
      for (let part = 1; part <= PARTS; part += 1) loop.push(curveAt(ends, part / PARTS));
      at += 1 + 2 * count;
    } else { if (loop?.length) loop.push(loop[0]); at += 1; }
  }
  if (paint !== "area") for (const one of loops) for (let index = 1; index < one.length; index += 1) plan.lines.push({ a: one[index - 1], b: one[index], layer: "", group: null });
  if (paint === "line" || /^#f[a-f]f[a-f]f[a-f]$/i.test(colour)) return;
  const closed = loops.map((one) => (Math.hypot(one[0][0] - one.at(-1)[0], one[0][1] - one.at(-1)[1]) < 1e-9 ? one.slice(0, -1) : one)).filter((one) => one.length > 2);
  if (!closed.length) return;
  const [left, low, right, high] = boxOf(closed.flat());
  const thick = thicknessOf(closed);
  if (Math.max(right - left, high - low) >= LETTER && thick >= WALL[0] && thick <= WALL[1]) plan.fills.push({ loops: closed, layer: "", solid: true });
}

function curveAt(ends, share) {
  let held = ends;
  while (held.length > 1) held = held.slice(1).map(([x, y], index) => [held[index][0] * (1 - share) + x * share, held[index][1] * (1 - share) + y * share]);
  return held[0];
}

export default async function () {
  const document = await PDFDocument.create();
  const page = document.addPage([400, 300]);
  for (let index = 0; index < FEW; index += 1) page.drawLine({ start: { x: 10, y: 10 * index }, end: { x: 380, y: 10 * index } });
  page.drawRectangle({ x: 10, y: 10, width: 8.5, height: 200, color: rgb(0.5, 0.5, 0.5) });
  page.drawText("M 1:100", { x: 20, y: 280, size: 9 });
  const { lines, fills, texts, unit } = await readPdf(await document.save());
  return { lines: lines.length, fills: fills.length, texts: texts.length, unit };
}
$f_c47f26dd$, 'UTF8'), 5974, 'c47f26dda2d7cc882de5ee1ed41a9972ef4d5546e8d3abda096da40ecd286bf2', true),
  ('scripts/sample-plans.js', convert_to($f_64c8710c$import { writeFile } from "node:fs/promises";

const LAYERS = ["Wand - Tragend", "Tür", "Fenster", "Raumstempel", "Bemaßung", "Höhenkoten", "Aufbauten", "Möblierung"];

/** A small house with two flats' worth of rooms, as approved ("before") and as it is planned today ("after"). Metres. */
export function sampleDxf(state, { shift = [0, 0], unit = 1, splitWalls = false } = {}) {
  const today = state === "after";
  const out = [];
  const put = (...pairs) => { for (let index = 0; index < pairs.length; index += 2) out.push(pairs[index], pairs[index + 1]); };
  const x = (value) => ((value + shift[0]) / unit).toFixed(6);
  const y = (value) => ((value + shift[1]) / unit).toFixed(6);
  const line = (layer, x1, y1, x2, y2) => put(0, "LINE", 8, layer, 10, x(x1), 20, y(y1), 11, x(x2), 21, y(y2));
  const text = (layer, words, px, py, height = 0.18) => put(0, "TEXT", 8, layer, 10, x(px), 20, y(py), 40, height / unit, 1, words);

  const piece = (x1, y1, x2, y2) => {
    put(0, "HATCH", 8, LAYERS[0], 2, "SOLID", 70, 1, 71, 0, 91, 1, 92, 3, 72, 0, 73, 1, 93, 4);
    for (const [px, py] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) put(10, x(px), 20, y(py));
    put(97, 0, 75, 1, 76, 1, 98, 0);
    line(LAYERS[0], x1, y1, x2, y1); line(LAYERS[0], x2, y1, x2, y2); line(LAYERS[0], x2, y2, x1, y2); line(LAYERS[0], x1, y2, x1, y1);
  };
  const wall = (from, to, low, high, upright, openings = []) => {
    const stops = [from, ...openings.flat().sort((a, b) => a - b), to];
    for (let index = 0; index < stops.length; index += 2) {
      const ends = splitWalls && stops[index + 1] - stops[index] > 1 ? [[stops[index], stops[index] + 0.7], [stops[index] + 0.7, stops[index + 1]]] : [[stops[index], stops[index + 1]]];
      for (const [start, end] of ends) if (upright) piece(low, start, high, end); else piece(start, low, end, high);
    }
  };
  const door = (hinge, y0, turn = 0) => put(0, "INSERT", 8, LAYERS[1], 2, "DOOR90", 10, x(hinge), 20, y(y0), 41, 1 / unit, 42, 1 / unit, 43, 1, 50, turn);
  const window = (from, to, low) => { for (const offset of [0, 0.12, 0.18, 0.3]) line(LAYERS[2], from, low + offset, to, low + offset); line(LAYERS[2], from, low, from, low + 0.3); line(LAYERS[2], to, low, to, low + 0.3); };

  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, unit === 1 ? 6 : unit === 0.01 ? 5 : 4, 0, "ENDSEC");
  put(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER", 70, LAYERS.length);
  for (const name of LAYERS) put(0, "LAYER", 2, name, 70, 0, 62, 7, 6, "CONTINUOUS");
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "BLOCKS", 0, "BLOCK", 8, "0", 2, "DOOR90", 70, 0, 10, 0, 20, 0);
  put(0, "LINE", 8, "0", 10, 0, 20, 0, 11, 0, 21, 0.9, 0, "ARC", 8, "0", 10, 0, 20, 0, 40, 0.9, 50, 0, 51, 90, 0, "ENDBLK", 0, "ENDSEC");
  put(0, "SECTION", 2, "ENTITIES");
  wall(0, 10, 0, 0.3, false, [[4.4, 5.4]]);
  wall(0, 10, 6.7, 7, false, today ? [[1.5, 3]] : [[1.5, 3], [6.5, 8]]);
  wall(0.3, 6.7, 0, 0.3, true);
  wall(0.3, 6.7, 9.7, 10, true);
  wall(0.3, 9.7, 2, 2.2, false, [today ? [2.9, 3.8] : [2, 2.9], [7, 7.9]]);
  wall(2.2, 6.7, 4.9, 5.1, true);
  if (today) wall(2.2, 6.7, 8, 8.1, true, [[4, 4.9]]);
  door(today ? 2.9 : 2, 2.2);
  door(7, 2.2);
  if (today) door(8, 4, 90);
  window(1.5, 3, 6.7);
  if (!today) window(6.5, 8, 6.7);
  const stamp = (px, py, rows) => rows.forEach((row, index) => text(LAYERS[3], row, px, py - index * 0.3));
  stamp(1.2, 4.6, ["01", "Zimmer", "20,70 m²"]);
  stamp(5.5, 4.6, today ? ["02", "Wohnküche", "13,05 m²"] : ["02", "Wohnküche", "20,70 m²"]);
  if (today) stamp(8.3, 4.6, ["04", "Abstellraum", "7,20 m²"]);
  stamp(1.2, 1.5, ["03", "Vorraum", "15,98 m²"]);
  line(LAYERS[4], 0, -1, 10, -1); text(LAYERS[4], "10,00", 4.7, -0.9);
  if (today) { line(LAYERS[4], 5.1, 6.2, 8, 6.2); text(LAYERS[4], "2,90", 6.2, 6.3); }
  text(LAYERS[5], "±0,00", 6.5, 1.2);
  text(LAYERS[6], today ? "AW02" : "AW01", 10.4, 3.4);
  line(LAYERS[7], 0.5, 6.2, 1.4, 6.2);
  put(0, "ENDSEC", 0, "EOF");
  let body = "";
  for (let index = 0; index < out.length; index += 2) body += `${out[index]}\n${String(out[index + 1]).replace(/[^\x20-\x7e]/g, (sign) => `\\U+${sign.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`)}\n`;
  return body;
}

export default async function () {
  for (const state of ["before", "after"]) await writeFile(`/workspace/plan-${state}.dxf`, sampleDxf(state));
}
$f_64c8710c$, 'UTF8'), 4397, '64c8710ca21fddf8249a160f5014ea79d9f170d34a775ab659511d5142e675e0', true),
  ('scripts/twins.js', convert_to($f_0e7247d7$import { distance } from "/workspace/skills/plan-revision/scripts/geometry.js";
import { meaning } from "/workspace/skills/plan-revision/scripts/compare.js";

const NEAR = 0.4;
const FEWEST = 3;

/** Where the CAD file and the PDF of one plan give different figures at the same spot: [{ dxf, pdf, at }], or null when the two cannot be laid over each other. */
export function disagreements(drawing, sheet) {
  const [ours, theirs] = [drawing, sheet].map(({ texts, dimensions }) => [...texts, ...dimensions.flatMap((one) => one.texts)].map((text) => ({ ...text, ...meaning(text.text) })));
  const once = (texts) => { const seen = new Map(); for (const text of texts) seen.set(text.value, seen.has(text.value) ? null : text); return seen; };
  const [first, second] = [once(ours), once(theirs)];
  const shifts = [...first].filter(([value, text]) => text && second.get(value)).map(([value, text]) => [text.at[0] - second.get(value).at[0], text.at[1] - second.get(value).at[1]]);
  if (shifts.length < FEWEST) return null;
  const middle = (axis) => shifts.map((shift) => shift[axis]).sort((a, b) => a - b)[Math.floor(shifts.length / 2)];
  const [dx, dy] = [middle(0), middle(1)];
  if (shifts.filter(([x, y]) => Math.hypot(x - dx, y - dy) < NEAR).length * 2 < shifts.length) return null;
  const laid = theirs.map((text) => ({ ...text, at: [text.at[0] + dx, text.at[1] + dy] }));
  const hasTwin = (text, others) => others.some((other) => other.value === text.value && distance(other.at, text.at) < 2 * NEAR);
  const spare = laid.filter((text) => /\d/.test(text.text) && !hasTwin(text, ours));
  return ours.filter((text) => /\d/.test(text.text) && !hasTwin(text, laid)).flatMap((text) => {
    const other = spare.filter((one) => one.kind === text.kind && distance(one.at, text.at) < NEAR).sort((a, b) => distance(a.at, text.at) - distance(b.at, text.at))[0];
    return other ? [{ dxf: text.text, pdf: other.text, at: text.at }] : [];
  });
}

export default async function () {
  const text = (words, x, y) => ({ text: words, at: [x, y] });
  const plan = (door, shift) => ({ dimensions: [], texts: [text("01", 1 + shift, 1), text("02", 4 + shift, 1), text("Vorraum", 2 + shift, 3), text(door, 5 + shift, 5)] });
  return disagreements(plan("0,90", 0), plan("0,80", 7));
}
$f_0e7247d7$, 'UTF8'), 2277, '0e7247d7ccc7e6dd1eb0029acb88a6cd75339294d1b560c129c92d51eabfece6', true),
  ('scripts/words.js', convert_to($f_d5d2692f$const WORDS = {
  de: {
    kept: "unverändert", gone: "entfällt", new: "neu", unsure: "zu klären", dimension: "Bemaßung neuer Teile", list: "Änderungsliste", number: "Nr.", what: "Änderung", where: "Ort", detail: "Einzelheiten", before: "Bewilligter Stand", after: "Aktueller Stand", scale: "Maßstab", noChanges: "Keine Änderung gefunden.",
    door: { new: "Tür neu", gone: "Tür entfällt", moved: "Tür versetzt", changed: "Tür geändert" }, window: { new: "Fenster neu", gone: "Fenster entfällt", moved: "Fenster versetzt", changed: "Fenster geändert" },
    wall: { new: "Wand neu", gone: "Wand entfällt", moved: "Wand versetzt", changed: "Wand geändert" }, room: { new: "Raumstempel neu", gone: "Raumstempel entfällt", changed: "Raumstempel geändert" },
    stair: { new: "Treppe neu", gone: "Treppe entfällt", changed: "Treppe geändert" }, furniture: { new: "Einrichtung neu", gone: "Einrichtung entfällt", changed: "Einrichtung geändert" }, tag: { new: "Aufbau neu", gone: "Aufbau entfällt", changed: "Aufbau geändert" }, level: { new: "Höhenkote neu", gone: "Höhenkote entfällt", changed: "Höhenkote geändert" }, other: { new: "Zeichnung ergänzt", gone: "Zeichnung entfällt", changed: "Zeichnung geändert" },
    opened: "Wand wird geöffnet", closed: "Öffnung wird Wand", by: (far) => `um ${far} cm`, wide: (now, was) => `${now} m statt ${was} m breit`, long: (meters) => `${meters} m lang`, doors: (count) => (count === 1 ? "mit einer Tür" : `mit ${count} Türen`), windows: (count) => (count === 1 ? "mit einem Fenster" : `mit ${count} Fenstern`), instead: (now, was) => `${now} statt ${was}`, near: (room) => `bei ${room}`,
    small: "Abweichung unter 2 cm: Änderung oder nur neu gezeichnet?", twin: (dxf, pdf) => `In der CAD-Datei ${dxf}, im PDF ${pdf}: Was gilt?`, twinTitle: "CAD-Datei und PDF widersprechen sich",
  },
  en: {
    kept: "unchanged", gone: "removed", new: "new", unsure: "to be settled", dimension: "Dimensions of new parts", list: "List of changes", number: "No.", what: "Change", where: "Place", detail: "Details", before: "Approved plan", after: "Current plan", scale: "Scale", noChanges: "No change found.",
    door: { new: "New door", gone: "Door removed", moved: "Door moved", changed: "Door changed" }, window: { new: "New window", gone: "Window removed", moved: "Window moved", changed: "Window changed" },
    wall: { new: "New wall", gone: "Wall removed", moved: "Wall moved", changed: "Wall changed" }, room: { new: "New room stamp", gone: "Room stamp removed", changed: "Room stamp changed" },
    stair: { new: "New stair", gone: "Stair removed", changed: "Stair changed" }, furniture: { new: "New fittings", gone: "Fittings removed", changed: "Fittings changed" }, tag: { new: "New build-up", gone: "Build-up removed", changed: "Build-up changed" }, level: { new: "New level", gone: "Level removed", changed: "Level changed" }, other: { new: "Added to the drawing", gone: "Removed from the drawing", changed: "Drawing changed" },
    opened: "the wall is opened", closed: "the opening becomes wall", by: (far) => `by ${far} cm`, wide: (now, was) => `${now} m wide instead of ${was} m`, long: (meters) => `${meters} m long`, doors: (count) => (count === 1 ? "with one door" : `with ${count} doors`), windows: (count) => (count === 1 ? "with one window" : `with ${count} windows`), instead: (now, was) => `${now} instead of ${was}`, near: (room) => `near ${room}`,
    small: "Less than 2 cm off: a change, or only drawn again?", twin: (dxf, pdf) => `${dxf} in the CAD file, ${pdf} in the PDF: which one holds?`, twinTitle: "CAD file and PDF disagree",
  },
};
export function wordsOf(language) {
  if (!WORDS[language]) throw new Error(`There are words for ${Object.keys(WORDS).join(" and ")}, not for ${language}.`);
  return WORDS[language];
}

/** What a change is called in the list, where it is and what is known of it. */
export function described(change, language) {
  const words = wordsOf(language);
  const figure = (value) => value.toLocaleString(language === "de" ? "de-AT" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const where = change.near ? words.near(change.near) : "";
  const doubt = (change.unsure ?? []).map((reason) => (reason === "twin" ? words.twin(change.twin.dxf, change.twin.pdf) : words[reason]));
  if (change.twin) return { title: words.twinTitle, where, detail: doubt.join(" ") };
  if (change.text) {
    const { before, after, of } = change.text;
    const state = !before.length ? "new" : !after.length ? "gone" : "changed";
    const detail = state === "changed" ? words.instead(after.join(" "), before.join(" ")) : [...before, ...after].join(" ");
    return { title: (words[change.kind] ?? words.other)[state], where: of && of !== after.join(" ") ? of : where, detail: [detail, ...doubt].join(". ") };
  }
  const { kind, gone, new: added, movedBy, width } = change;
  const [was, is] = ["door", "window"].includes(kind) ? [gone[`${kind}s`], added[`${kind}s`]] : kind === "wall" && (gone.wallArea || added.wallArea) ? [gone.wallArea, added.wallArea] : [gone.drawn, added.drawn];
  const state = !was ? "new" : !is ? "gone" : movedBy ? "moved" : "changed";
  const named = words[kind] ?? words.other;
  const details = [];
  if (movedBy) details.push(words.by((Math.round(movedBy * 1000) / 10).toLocaleString(language)));
  if (width) details.push(words.wide(figure(width.after), figure(width.before)));
  if (kind === "wall") {
    for (const side of (movedBy ? [added] : [added, gone]).filter(({ wallLength }) => wallLength)) {
      details.push(`${state === "changed" ? `${side === added ? words.new : words.gone}: ` : ""}${words.long(figure(side.wallLength))}`);
      if (side.doors) details.push(words.doors(side.doors));
      if (side.windows) details.push(words.windows(side.windows));
    }
  }
  if (["door", "window"].includes(kind)) {
    if (!was && gone.wallArea) details.push(words.opened);
    if (!is && added.wallArea) details.push(words.closed);
  }
  return { title: named[state] ?? named.changed, where, detail: [details.join(", "), ...doubt].filter(Boolean).join(". ") };
}

export default async function () {
  return described({ kind: "door", gone: { drawn: ["door"], doors: 1, wallArea: 0.18 }, new: { drawn: ["door"], doors: 1 }, movedBy: 0.88, near: "03 Vorraum" }, "de");
}
$f_d5d2692f$, 'UTF8'), 6349, 'd5d2692f90f2da3c4b82fd20f4d8d29aa14335506bd818c4a6d6b08154611802', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'plan-revision'
  AND "platform_skills"."revision" = '0aaf71fe5a10f2e1207eaf9fc60d64dccf57d0f3141c67339848e793b72d7e7f'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'plan-revision' AND "created_by" = 'migration' AND "revision" = '0aaf71fe5a10f2e1207eaf9fc60d64dccf57d0f3141c67339848e793b72d7e7f'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

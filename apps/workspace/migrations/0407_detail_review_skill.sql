-- 0407: the platform skill detail-review reads a 2D detail from a DXF, a
-- plotted PDF or a detail window of the open model, measures it, sets numbered
-- notes with their source and draws variants.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- detail-review: 10 files, revision 5bd89b59f0143a0da43330b77926a30021dce69128972dfdaf746171d14e3107
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'detail-review',
  $s_a8b98edb$A construction detail to look over, a layer or joint to measure in a DXF, a plotted PDF or a detail window of the open Archicad model, or a variant of one to draw? Sets numbered notes with reason and source into the drawing.$s_a8b98edb$,
  $s_6f32f95e$# Look over a construction detail

You are the colleague who looks at the detail with them: you remind, they check and decide. The scripts measure what is drawn, you say what it means, and each reason comes from a source. For the open model read `open-model` too: it says how a change is proposed.

## Read it

```js
import { readDetail, overview } from "/workspace/skills/detail-review/scripts/detail.js"
export default async () => overview(await readDetail({ file: "/workspace/in/detail.dxf" }))
```

- A PDF takes `page`, and `scale` (10 for 1:10) where the page does not name one. A detail in the open model is `readDetail({ read, drawing: "D-04", scale: 10 })`, where `read` in ARCHOS's own chat is `async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result` with `import tools from "agent-tools"`, and in a script-run for every other client `(input) => tools.cad_read({ id: "<project id>", ...input })`.
- Look at the drawing yourself as well. The scripts see areas, lines and words, not what a drawing means.
- `doubt` says that the labels do not fit the scale or the unit. Settle that first, or every measure is wrong.
- `drawings` lists several drawings in one file: read one with `within`. Two that look alike may be a variant and its original, so ask which one counts.
- `unread` and `hiddenOnLayersOrPaper` are what is missing from the reading. Say it when it matters.
- A DWG cannot be read: ask for a DXF of it. A scan has nothing to measure: say what you see and ask for the plotted PDF.
- A layer drawn only with lines is no part. `cutThrough(detail, from, to)` says what a straight cut passes, and `joints` where parts touch.

## What to look for

Ask which subjects matter if the person has not said it, else take all: fire, building physics, sealing, drainage.

```js
import { measured } from "/workspace/skills/detail-review/scripts/check.js"
measured(detail, {
  roles: { P2: "structure", P3: "insulation", P4: "membrane", P5: "covering", P1: "metal" },
  limits: { upstand: { min: 150, source: "<the place you read it in>" } },
  inside: [900, -150], outside: [900, 700],
})
```

- You give every part its role from its label, hatch and layer. A part whose role you cannot tell is a question to the person. `inside` and `outside` are points in the open air of the drawing.
- `upstand` is the height of the membrane above the finished surface. `gap` is a break in it. `slope` is its fall in percent.
- `heat` is the way from inside to outside with the least insulation. 0 means that something runs straight through; far less than `usual` is a weak place. It is geometry, not a calculated heat loss, and it says nothing where the drawing is cut off.
- `label` and `dimension` are words that contradict what is drawn. `unlabelled` is a layer nobody named.
- Limits are not built in. Look each one up in the building law and standards you can search and in the office's own rules, for the country and the kind of roof or wall at hand, and give the place as `source`. Not found: it is a question, never a number from memory.
- Fire has no script: for each layer that runs over an opening, a party wall or the edge of a compartment, look up what its material has to be and whether the drawing says it.
- What is not drawn (an overflow, a drip edge, a fire barrier) may stand in another detail. Ask, do not claim.

## Set the notes

Show the notes in the chat first: at most what matters, most important first, each with its place, what is drawn, what is asked for and the source. Then offer to set them into the drawing.

```js
import { notesInArchicad, notesInDxf, notesOnPage } from "/workspace/skills/detail-review/scripts/notes.js"
const notes = [{ at: [1790, 580], topic: "sealing", text: "Hochzug prüfen: gezeichnet 12 cm über dem Kies, gefordert 15 cm.", source: "<Fundstelle>" },
  { at: [1800, 650], topic: "physics", text: "Attika innen ohne Dämmung. Ist das so gewollt?", question: true }]
```

- Open model: `notesInArchicad(detail, notes, { note }).change` goes to `cad-change` `act: preview`. `note` is the sentence on the card.
- PDF in the project: `notesOnPage(detail, notes).items` go to `annotation-batch-create`. Give each a `subject`: when the person says that it is meant so, set that finding aside with the reason `intended`, and it is not raised again.
- DXF: write `notesInDxf(bytes, detail, notes, { layer: "Hinweise" }).bytes` to `/workspace/out/` under a new name. The file they gave stays as it is.
- Something meant so stays: do not repeat it. In the model and in a DXF, offer to keep such a decision as a note of the project, and look there before the next check.

## Draw a variant

```js
import { stretched, variantBeside, variantDxf } from "/workspace/skills/detail-review/scripts/variant.js"
const higher = stretched(detail, { through: [1795, 520], direction: [0, 1], by: 30, parts: ["P4"] })
```

- `stretched` pushes everything beyond a line: through the middle of a layer it makes it thicker, across an upstand it makes it higher. A thickness carries the place it was measured at: take that for the line.
- Read `opens`, `overlaps` and `turned` and say what no longer fits. `labelsToChange` are words that are now wrong: give the new ones in `texts`, by `note`.
- Open model: `variantBeside(detail, higher, { note, title, texts }).change` draws it beside the original as a card. `left` names what it could not copy. DXF: `variantDxf(bytes, detail, higher, texts)` is a new file.
- A variant is a proposal. Which one is built is theirs to say.

## Say

- Say once per check that this reminds them and does not replace their own check.
- Say what was not looked at: the subjects left out, what could not be read, details that were only named.
- A detail the person wants to use again can be kept: offer to file the checked drawing with the office's documents.$s_6f32f95e$,
  $s_f431a16b${"title":"Look over a construction detail"}$s_f431a16b$::jsonb,
  true, 'always', '5bd89b59f0143a0da43330b77926a30021dce69128972dfdaf746171d14e3107', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_17a96208$---
name: detail-review
description: A construction detail to look over, a layer or joint to measure in a DXF, a plotted PDF or a detail window of the open Archicad model, or a variant of one to draw? Sets numbered notes with reason and source into the drawing.
metadata:
  title: Look over a construction detail
---

# Look over a construction detail

You are the colleague who looks at the detail with them: you remind, they check and decide. The scripts measure what is drawn, you say what it means, and each reason comes from a source. For the open model read `open-model` too: it says how a change is proposed.

## Read it

```js
import { readDetail, overview } from "/workspace/skills/detail-review/scripts/detail.js"
export default async () => overview(await readDetail({ file: "/workspace/in/detail.dxf" }))
```

- A PDF takes `page`, and `scale` (10 for 1:10) where the page does not name one. A detail in the open model is `readDetail({ read, drawing: "D-04", scale: 10 })`, where `read` in ARCHOS's own chat is `async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result` with `import tools from "agent-tools"`, and in a script-run for every other client `(input) => tools.cad_read({ id: "<project id>", ...input })`.
- Look at the drawing yourself as well. The scripts see areas, lines and words, not what a drawing means.
- `doubt` says that the labels do not fit the scale or the unit. Settle that first, or every measure is wrong.
- `drawings` lists several drawings in one file: read one with `within`. Two that look alike may be a variant and its original, so ask which one counts.
- `unread` and `hiddenOnLayersOrPaper` are what is missing from the reading. Say it when it matters.
- A DWG cannot be read: ask for a DXF of it. A scan has nothing to measure: say what you see and ask for the plotted PDF.
- A layer drawn only with lines is no part. `cutThrough(detail, from, to)` says what a straight cut passes, and `joints` where parts touch.

## What to look for

Ask which subjects matter if the person has not said it, else take all: fire, building physics, sealing, drainage.

```js
import { measured } from "/workspace/skills/detail-review/scripts/check.js"
measured(detail, {
  roles: { P2: "structure", P3: "insulation", P4: "membrane", P5: "covering", P1: "metal" },
  limits: { upstand: { min: 150, source: "<the place you read it in>" } },
  inside: [900, -150], outside: [900, 700],
})
```

- You give every part its role from its label, hatch and layer. A part whose role you cannot tell is a question to the person. `inside` and `outside` are points in the open air of the drawing.
- `upstand` is the height of the membrane above the finished surface. `gap` is a break in it. `slope` is its fall in percent.
- `heat` is the way from inside to outside with the least insulation. 0 means that something runs straight through; far less than `usual` is a weak place. It is geometry, not a calculated heat loss, and it says nothing where the drawing is cut off.
- `label` and `dimension` are words that contradict what is drawn. `unlabelled` is a layer nobody named.
- Limits are not built in. Look each one up in the building law and standards you can search and in the office's own rules, for the country and the kind of roof or wall at hand, and give the place as `source`. Not found: it is a question, never a number from memory.
- Fire has no script: for each layer that runs over an opening, a party wall or the edge of a compartment, look up what its material has to be and whether the drawing says it.
- What is not drawn (an overflow, a drip edge, a fire barrier) may stand in another detail. Ask, do not claim.

## Set the notes

Show the notes in the chat first: at most what matters, most important first, each with its place, what is drawn, what is asked for and the source. Then offer to set them into the drawing.

```js
import { notesInArchicad, notesInDxf, notesOnPage } from "/workspace/skills/detail-review/scripts/notes.js"
const notes = [{ at: [1790, 580], topic: "sealing", text: "Hochzug prüfen: gezeichnet 12 cm über dem Kies, gefordert 15 cm.", source: "<Fundstelle>" },
  { at: [1800, 650], topic: "physics", text: "Attika innen ohne Dämmung. Ist das so gewollt?", question: true }]
```

- Open model: `notesInArchicad(detail, notes, { note }).change` goes to `cad-change` `act: preview`. `note` is the sentence on the card.
- PDF in the project: `notesOnPage(detail, notes).items` go to `annotation-batch-create`. Give each a `subject`: when the person says that it is meant so, set that finding aside with the reason `intended`, and it is not raised again.
- DXF: write `notesInDxf(bytes, detail, notes, { layer: "Hinweise" }).bytes` to `/workspace/out/` under a new name. The file they gave stays as it is.
- Something meant so stays: do not repeat it. In the model and in a DXF, offer to keep such a decision as a note of the project, and look there before the next check.

## Draw a variant

```js
import { stretched, variantBeside, variantDxf } from "/workspace/skills/detail-review/scripts/variant.js"
const higher = stretched(detail, { through: [1795, 520], direction: [0, 1], by: 30, parts: ["P4"] })
```

- `stretched` pushes everything beyond a line: through the middle of a layer it makes it thicker, across an upstand it makes it higher. A thickness carries the place it was measured at: take that for the line.
- Read `opens`, `overlaps` and `turned` and say what no longer fits. `labelsToChange` are words that are now wrong: give the new ones in `texts`, by `note`.
- Open model: `variantBeside(detail, higher, { note, title, texts }).change` draws it beside the original as a card. `left` names what it could not copy. DXF: `variantDxf(bytes, detail, higher, texts)` is a new file.
- A variant is a proposal. Which one is built is theirs to say.

## Say

- Say once per check that this reminds them and does not replace their own check.
- Say what was not looked at: the subjects left out, what could not be read, details that were only named.
- A detail the person wants to use again can be kept: offer to file the checked drawing with the office's documents.
$f_17a96208$, 'UTF8'), 6196, '17a9620875bdabea636928d968260bd58730c40a7eaf68dc567371d6fe22f7d1', true),
  ('scripts/archicad.js', convert_to($f_b5bd5d19$import { arcPoints, bentSide, distance } from "/workspace/skills/detail-review/scripts/geometry.js";
import { sampleShapes } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const MILLIMETRES = 1000;
const BATCH = 500;
const WINDOWS = ["Detail", "Worksheet", "Section", "Elevation", "InteriorElevation"];
const ARCHICADS_OWN = new Set(["CutPlane", "Detail", "Worksheet", "Hotspot", "Camera", "ChangeMarker"]);

/** Archicad answers a setting that is not used with an id of zeros. */
export const named = (attribute) => (attribute && !/^[0-]*$/.test(attribute.guid) ? attribute.guid : undefined);
const point = ({ x, y }) => [x * MILLIMETRES, y * MILLIMETRES];
const asked = async (read, name, args) => (await read({ view: "call", name, arguments: args })).answer;
export const inMetres = ([x, y]) => ({ x: Math.round(x * 100) / 100 / MILLIMETRES, y: Math.round(y * 100) / 100 / MILLIMETRES });

/** The drawings of the open model a detail can stand in: details, worksheets and sections, each with the name Archicad shows. */
export async function drawingsOf(read, types = WINDOWS) {
  const { databases } = await asked(read, "navigator_get_databases", { types });
  return databases.map(({ type, databaseId, name, referenceId }) => ({ guid: databaseId.guid, type, name: name ?? "", number: referenceId ?? "" }));
}

/** The one drawing a name or number means. Several or none are refused with the names there are. */
export async function drawingNamed(read, wanted, types) {
  const all = await drawingsOf(read, types);
  const word = wanted.trim().toLowerCase();
  const titled = ({ name, number }) => `${number} ${name}`.trim().toLowerCase();
  const tests = [(one) => one.guid.toLowerCase() === word, (one) => one.number.toLowerCase() === word || one.name.toLowerCase() === word || titled(one) === word, (one) => titled(one).includes(word)];
  for (const test of tests) {
    const found = all.filter(test);
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Error(`"${wanted}" fits several drawings: ${found.map((one) => `${one.number} ${one.name} (${one.guid})`.trim()).join(", ")}. Ask which one, and give its guid.`);
  }
  throw new Error(`No drawing is called "${wanted}". There are: ${all.slice(0, 40).map(({ number, name }) => `${number} ${name}`.trim()).join(", ") || "none"}.`);
}

function outline(corners, arcs = [], closed = true) {
  const bends = new Map(arcs.map(({ begIndex, arcAngle }) => [begIndex, arcAngle]));
  const points = corners.map(point);
  if (closed && points.length > 1 && distance(points[0], points.at(-1)) < 0.01) points.pop();
  return points.flatMap((corner, index) => {
    const next = points[index + 1] ?? (closed ? points[0] : null);
    return next ? bentSide(corner, next, bends.get(index) ?? 0) : [corner];
  });
}

function drawn({ type, details }) {
  if (type === "Hatch") return { corners: outline(details.coordinates, details.arcs), holes: (details.holes ?? []).map((hole) => outline(hole.polygonOutline ?? hole.polygonCoordinates, hole.polygonArcs)), fill: named(details.buildingMaterialId) ?? named(details.fillId) ?? "" };
  if (type === "Line") return { points: [point(details.begCoordinate), point(details.endCoordinate)] };
  if (type === "PolyLine") return { points: outline(details.coordinates, details.arcs, false) };
  if (type === "Spline") return { points: details.coordinates.map(point), round: true };
  if (type === "Circle") return { points: arcPoints(point(details.origin), details.radius * MILLIMETRES, 0, 2 * Math.PI, details.ratio || 1, details.angle ?? 0), closed: true, round: true };
  if (type === "Arc") {
    const [from, to] = [details.begAngle ?? 0, details.endAngle ?? 2 * Math.PI];
    return { points: arcPoints(point(details.origin), details.radius * MILLIMETRES, from, to <= from ? to + 2 * Math.PI : to, details.ratio || 1, details.angle ?? 0), round: true };
  }
  if (type === "Text") {
    const [across, up] = [{ Left: 0, Middle: 1, Right: 2 }, { Bottom: 0, Middle: 1, Top: 2 }];
    const [, side = "Left", height = "Top"] = /^(Left|Middle|Right)(Top|Middle|Bottom)$/.exec(details.style?.anchor ?? "") ?? [];
    return { text: details.text, at: point(details.position), paper: details.height, turned: ((details.angle ?? 0) * 180) / Math.PI, anchor: [across[side], up[height]] };
  }
  if (type === "Label" && details.text) return { text: details.text, at: point(details.endCoordinate), paper: details.style?.height ?? 2, turned: 0, anchor: [0, 0], ...(details.hasLeaderLine === false ? {} : { tip: point(details.begCoordinate) }) };
  return null;
}

/**
 * What is drawn in one detail, worksheet or section window of the open model, in millimetres.
 * `scale` is 10 for a drawing at 1:10; it only says how large the texts stand.
 */
export async function shapesOfArchicad(read, { drawing, scale = 10 }) {
  const { guid, name, number, type } = await drawingNamed(read, drawing);
  const { elements } = await asked(read, "elements_get_all_elements", { databases: [{ databaseId: { guid } }] });
  const found = [];
  for (let from = 0; from < elements.length; from += BATCH) {
    const own = elements.slice(from, from + BATCH).map(({ elementId }) => ({ elementId }));
    let pageToken;
    do {
      const answer = await read({ view: "call", name: "elements_get_details_of_elements", arguments: { elements: own, fields: ["elementId", "type", "layerIndex", "details"], readFromOtherDatabases: true }, ...(pageToken ? { pageToken } : {}) });
      found.push(...answer.answer.detailsOfElements);
      pageToken = answer.nextPageToken;
    } while (pageToken);
  }
  const names = new Map();
  for (const kind of ["BuildingMaterial", "Fill", "Layer"]) {
    const { attributes } = await asked(read, "attributes_get_attributes_by_type", { attributeType: kind });
    for (const one of attributes) { names.set(one.attributeId.guid.toUpperCase(), one.name); if (kind === "Layer") names.set(one.index, one.name); }
  }
  const unread = {};
  const shapes = found.flatMap((one) => {
    if (one.error || ARCHICADS_OWN.has(one.type)) return [];
    const shape = drawn(one);
    if (!shape) { unread[one.type] = (unread[one.type] ?? 0) + 1; return []; }
    return [{ ...shape, id: one.elementId.guid, type: one.type, layer: names.get(one.layerIndex) ?? "", raw: { layerIndex: one.layerIndex, ...one.details }, ...(shape.fill ? { fill: names.get(shape.fill.toUpperCase()) ?? "" } : {}), ...(shape.text ? { size: shape.paper * scale } : {}) }];
  });
  if (!shapes.length) throw new Error(`"${name}" holds nothing that is drawn in 2D${Object.keys(unread).length ? `, only ${Object.keys(unread).join(", ")}` : ""}.`);
  return { shapes, unread, skipped: 0, millimetres: MILLIMETRES, unitFrom: "file", window: { guid, name, number, type, scale } };
}

/** Archicad with the sample parapet in a detail window, for trying a script without a model. */
export function sampleArchicad({ shapes = sampleShapes(), names = [["D-04", "Attika"]], materials = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal"] } = {}) {
  const guidOf = (kind, index) => `${kind}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  const small = ([x, y]) => ({ x: x / MILLIMETRES, y: y / MILLIMETRES });
  const drawing = [
    ...shapes.areas.map(({ layer, corners }) => ({ type: "Hatch", details: { coordinates: corners.map(small), buildingMaterialId: { guid: guidOf("b", materials.indexOf(layer)) }, zCoordinate: 0 } })),
    ...shapes.labels.map(({ text, at, tip }) => ({ type: "Label", details: { labelClass: "Text", text, hasLeaderLine: true, begCoordinate: small(tip), midCoordinate: small(at), endCoordinate: small(at), leaderLine: {}, style: { height: 2.5, fontName: "Sample" } } })),
    { type: "Text", details: { text: shapes.title.text, position: small(shapes.title.at), height: 3.5, angle: 0, style: { anchor: "LeftBottom" } } },
  ].map((one, index) => ({ elementId: { guid: guidOf("e", index) }, layerIndex: 1, ...one }));
  const answers = {
    navigator_get_databases: () => ({ databases: names.map(([number, name], index) => ({ type: "Detail", databaseId: { guid: guidOf("d", index) }, name, referenceId: number })) }),
    elements_get_all_elements: () => ({ elements: drawing.map(({ elementId }) => ({ elementId })) }),
    elements_get_details_of_elements: ({ elements }) => ({ detailsOfElements: elements.map(({ elementId }) => drawing.find((one) => one.elementId.guid === elementId.guid)) }),
    attributes_get_attributes_by_type: ({ attributeType }) => ({ attributes: attributeType === "BuildingMaterial" ? materials.map((name, index) => ({ attributeId: { guid: guidOf("b", index) }, index, name })) : attributeType === "Layer" ? [{ attributeId: { guid: guidOf("a", 1) }, index: 1, name: "Drawing" }] : [] }),
  };
  return async ({ name, arguments: args }) => ({ answer: answers[name](args) });
}

export default async function () {
  const { shapes, window } = await shapesOfArchicad(sampleArchicad(), { drawing: "D-04" });
  return { window: window.name, shapes: shapes.length, fills: shapes.filter(({ corners }) => corners).map(({ fill }) => fill) };
}
$f_b5bd5d19$, 'UTF8'), 9102, 'b5bd5d1962279be626ebf8bd6638cf60fa61d7d75e1bcf9e5628356b0b88f564', true),
  ('scripts/check.js', convert_to($f_fbdbac86$import { along, areaOf, boxOf, distance, edgesOf, jointOf, placeIn, round, roundPoint, stretches } from "/workspace/skills/detail-review/scripts/geometry.js";
import { fits, partOf, readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { sampleDxf, sampleShapes } from "/workspace/skills/detail-review/scripts/sample-detail.js";

export const ROLES = ["structure", "insulation", "membrane", "covering", "metal", "air", "other"];
const BESIDE = 60;
const STEEP = 30;
const ONE_UPSTAND = 80;
const MOST_CELLS = 400;
const CLOSED = 1;
const HAIRLINE = 8;

function sorted(detail, roles) {
  const found = Object.fromEntries(ROLES.map((role) => [role, []]));
  for (const [key, role] of Object.entries(roles)) {
    if (!found[role]) throw new Error(`There is no role "${role}". The roles are ${ROLES.join(", ")}.`);
    found[role].push(partOf(detail, key));
  }
  return found;
}

/** How far each upright run of the membrane reaches above the finished surface beside it. */
function upstands(detail, membranes, airs) {
  const [, low, , high] = detail.box;
  const solid = detail.parts.filter((part) => !airs.includes(part));
  const runs = membranes.flatMap(edgesOf).filter(([a, b]) => Math.abs(a[1] - b[1]) > STEEP && Math.abs(a[1] - b[1]) > 2 * Math.abs(a[0] - b[0])).map((side) => ({ x: (side[0][0] + side[1][0]) / 2, top: Math.max(side[0][1], side[1][1]) }));
  const groups = [];
  for (const run of runs.sort((a, b) => a.x - b.x)) {
    const last = groups.at(-1);
    if (last && run.x - last.right < ONE_UPSTAND) { last.right = run.x; last.top = Math.max(last.top, run.top); } else groups.push({ left: run.x, right: run.x, top: run.top });
  }
  return groups.flatMap(({ left, right, top }) => [left - BESIDE, right + BESIDE].flatMap((x) => {
    const line = [[x, low - 1], [x, high + 1]];
    const sealed = membranes.flatMap((shape) => edgesOf(shape)).flatMap(([a, b]) => ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0] ? [along(a, b, (x - a[0]) / (b[0] - a[0]))[1]] : [])).filter((y) => y < top - 1);
    if (!sealed.length) return [];
    const surface = Math.max(...sealed, ...solid.flatMap((part) => stretches(line, part).filter(([from]) => from + low - 1 < top - 1).map(([, to]) => to + low - 1)));
    return surface < top ? [{ mm: round(top - surface), at: roundPoint([x < left ? left : right, top]), surface: round(surface) }] : [];
  }));
}

function gaps(membranes) {
  const groups = membranes.map((shape) => [shape]);
  const between = (a, b) => a.flatMap((one) => b.map((other) => jointOf(one, other))).sort((p, q) => p.gap - q.gap)[0];
  const found = [];
  while (groups.length > 1) {
    const near = groups.slice(1).map((other, index) => ({ index: index + 1, ...between(groups[0], other) })).sort((a, b) => a.gap - b.gap)[0];
    if (near.gap > CLOSED) found.push({ mm: near.gap, at: near.at }); 
    groups[0].push(...groups.splice(near.index, 1)[0]);
  }
  return found;
}

function slopes(shapes) {
  return shapes.flatMap((shape) => {
    const longest = edgesOf(shape).filter(([a, b]) => Math.abs(b[1] - a[1]) < 0.36 * Math.abs(b[0] - a[0])).sort((a, b) => distance(...b) - distance(...a))[0];
    if (!longest) return [];
    const [a, b] = longest[0][0] < longest[1][0] ? longest : [longest[1], longest[0]];
    const percent = round((100 * Math.abs(b[1] - a[1])) / (b[0] - a[0]), 2);
    return [{ part: shape.key, percent, falls: percent < 0.05 ? "level" : b[1] < a[1] ? "right" : "left", at: roundPoint(along(a, b, 0.5)) }];
  });
}

class Queue {
  #items = [];
  get size() { return this.#items.length; }
  push(cost, cell) {
    const items = this.#items;
    let at = items.push([cost, cell]) - 1;
    while (at > 0) { const up = (at - 1) >> 1; if (items[up][0] <= items[at][0]) break; [items[up], items[at]] = [items[at], items[up]]; at = up; }
  }
  pop() {
    const items = this.#items;
    const [first, last] = [items[0], items.pop()];
    if (items.length) {
      items[0] = last;
      for (let at = 0; ;) { const [left, right] = [2 * at + 1, 2 * at + 2]; let least = at; if (left < items.length && items[left][0] < items[least][0]) least = left; if (right < items.length && items[right][0] < items[least][0]) least = right; if (least === at) break; [items[least], items[at]] = [items[at], items[least]]; at = least; }
    }
    return first;
  }
}

/** A membrane, or a hairline left open between two parts, leads no heat along itself: its cells go to the parts beside it. */
function withoutSheets(cells, isSheet, isHairline, reach, beside) {
  const filled = Int16Array.from(cells, (own, index) => (isSheet(index) ? -2 : own));
  let edge = [...filled.keys()].filter((index) => filled[index] >= 0);
  for (let step = 1; edge.length; step += 1) {
    const next = [];
    for (const index of edge) for (const other of beside(index)) if (filled[other] === -2 || (step <= reach && filled[other] === -1 && isHairline(other))) { filled[other] = filled[index]; next.push(other); }
    edge = next;
  }
  return filled;
}

/**
 * The way from the warm side to the cold side that passes the least insulation, over a grid of the drawing.
 * `insulation` is the insulation on that way in mm: 0 means that something runs from inside to outside without any.
 */
export function weakestWay(detail, { roles, inside, outside, frame = detail.box }) {
  const kinds = sorted(detail, roles);
  if (!kinds.insulation.length) throw new Error("No part has the role insulation.");
  const [left, low, right, high] = boxOf([[frame[0], frame[1]], [frame[2], frame[3]], inside, outside]);
  const cell = Math.max(2, Math.max(right - left, high - low) / MOST_CELLS);
  const [columns, rows] = [Math.max(1, Math.ceil((right - left) / cell)), Math.max(1, Math.ceil((high - low) / cell))];
  const cells = new Int16Array(columns * rows).fill(-1);
  const ordered = detail.parts.filter((part) => !kinds.air.includes(part)).sort((a, b) => areaOf(b) - areaOf(a));
  ordered.forEach((part, index) => {
    const edges = edgesOf(part);
    for (let row = 0; row < rows; row += 1) {
      const y = low + (row + 0.5) * cell;
      const hits = edges.flatMap(([a, b]) => (a[1] > y !== b[1] > y ? [a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])] : [])).sort((a, b) => a - b);
      for (let pair = 0; pair + 1 < hits.length; pair += 2) for (let column = Math.max(0, Math.ceil((hits[pair] - left) / cell - 0.5)); column < columns && left + (column + 0.5) * cell < hits[pair + 1]; column += 1) cells[row * columns + column] = index;
    }
  });
  const cellAt = ([x, y]) => Math.min(rows - 1, Math.max(0, Math.floor((y - low) / cell))) * columns + Math.min(columns - 1, Math.max(0, Math.floor((x - left) / cell)));
  const placeOf = (index) => [left + ((index % columns) + 0.5) * cell, low + (Math.floor(index / columns) + 0.5) * cell];
  const [begin, end] = [cellAt(inside), cellAt(outside)];
  for (const [index, word] of [[begin, "inside"], [end, "outside"]]) if (cells[index] !== -1) throw new Error(`The point for ${word} lies in ${ordered[cells[index]].key}. Give a point in the open air on that side.`);
  const beside = (index) => [index % columns ? index - 1 : -1, (index + 1) % columns ? index + 1 : -1, index - columns, index + columns].filter((one) => one >= 0 && one < cells.length);
  const outer = new Uint8Array(cells.length);
  const openFrom = (start, reach) => { const open = [start]; reach(start); while (open.length) for (const next of beside(open.pop())) if (cells[next] === -1 && reach(next)) open.push(next); };
  openFrom(end, (index) => !outer[index] && (outer[index] = 1));
  const warm = new Set();
  openFrom(begin, (index) => !warm.has(index) && warm.add(index));
  if (outer[begin]) throw new Error("Inside and outside are joined by open space, so the drawing does not close there. Give a frame [left, low, right, high] in mm that cuts the drawing off where its parts end.");
  const sheets = new Set(kinds.membrane.map((part) => ordered.indexOf(part)));
  const filled = withoutSheets(cells, (index) => sheets.has(cells[index]), (index) => cells[index] === -1 && !outer[index] && !warm.has(index), Math.ceil(HAIRLINE / cell), beside);
  const insulating = new Set(kinds.insulation.map((part) => ordered.indexOf(part)));
  const cost = new Float64Array(cells.length).fill(Infinity);
  const from = new Int32Array(cells.length).fill(-1);
  const queue = new Queue();
  cost[begin] = 0;
  queue.push(0, begin);
  let last = -1;
  while (queue.size) {
    const [spent, index] = queue.pop();
    if (spent > cost[index]) continue;
    if (outer[index]) { last = index; break; }
    for (const next of beside(index)) {
      const more = spent + (insulating.has(filled[next]) ? cell : 0) + 1e-4 * cell;
      if (more < cost[next]) { cost[next] = more; from[next] = index; queue.push(more, next); }
    }
  }
  if (last < 0) return null;
  const way = [];
  for (let index = last; index >= 0; index = from[index]) way.push(index);
  const solid = way.filter((index) => cells[index] >= 0);
  const through = [...new Set(solid.map((index) => ordered[cells[index]].key))].reverse();
  const insulation = solid.filter((index) => insulating.has(cells[index])).length * cell;
  return { insulation: round(insulation, 0), usual: Math.max(...kinds.insulation.flatMap(({ thicknesses = [] }) => thicknesses.slice(0, 1).map(({ mm }) => mm))), through, at: roundPoint(placeOf(solid[0])), exactTo: round(cell) };
}

function contradictions(detail) {
  const layers = detail.parts.flatMap((part) => (part.labels ?? []).filter(({ named }) => named && !part.thicknesses.some((one) => fits(one, named))).map(({ text, named }) => ({ kind: "label", topic: "drawing", part: part.key, text, named: named.mm, mm: part.thicknesses[0]?.mm ?? null, at: roundPoint(placeIn(part)) })));
  const written = detail.dimensions.flatMap(({ written: words, measured, at }) => {
    const value = Number(/^\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*$/.exec(words ?? "")?.[1]?.replace(",", "."));
    return !value || [1, 10, 1000].some((unit) => Math.abs(value * unit - measured) <= Math.max(1, 0.01 * measured)) ? [] : [{ kind: "dimension", topic: "drawing", text: words, mm: round(measured), at: roundPoint(at) }];
  });
  return [...layers, ...written];
}

/**
 * What can be measured in a detail, each with its place. A finding is a fact about the drawing, not yet a fault.
 * roles    what each part is, by key: { P1: "insulation" }. Lines have keys too: a membrane drawn as a line is "L3".
 * limits   what a source asks for: { upstand: { min: 150, source: "..." }, slope: { min: 2, source: "..." } }
 * inside, outside   a point in the open air on each side, for the way heat takes
 */
export function measured(detail, { roles = {}, limits = {}, inside, outside, frame }) {
  for (const [name, limit] of Object.entries(limits)) if (!["upstand", "slope"].includes(name) || !(limit.min > 0) || !limit.source?.trim()) throw new Error(`limits.${name} needs { min, source }, and only upstand and slope are measured. A limit without a source is a question, not a limit.`);
  const kinds = sorted(detail, roles);
  const judged = (value, limit) => (limit ? { asked: limit.min, source: limit.source, short: round(Math.max(0, limit.min - value), 2) } : {});
  const covered = new Set(detail.parts.filter(({ labels }) => labels?.length).map(({ layer, fill }) => `${layer}|${fill}`));
  const findings = [
    ...upstands(detail, kinds.membrane, kinds.air).map((one) => ({ kind: "upstand", topic: "sealing", ...one, ...judged(one.mm, limits.upstand) })),
    ...gaps(kinds.membrane).map((one) => ({ kind: "gap", topic: "sealing", ...one })),
    ...slopes(kinds.membrane).map((one) => ({ kind: "slope", topic: "drainage", ...one, ...judged(one.percent, limits.slope) })),
    ...contradictions(detail),
    ...detail.parts.filter((part) => !part.labels?.length && !covered.has(`${part.layer}|${part.fill}`)).map((part) => ({ kind: "unlabelled", topic: "drawing", part: part.key, mm: part.thicknesses[0]?.mm ?? null, at: roundPoint(placeIn(part)) })),
  ];
  if (inside && outside) { const way = weakestWay(detail, { roles, inside, outside, frame }); if (way) findings.push({ kind: "heat", topic: "physics", ...way }); }
  return findings.map((one, index) => ({ key: `F${index + 1}`, ...one }));
}

export default async function () {
  const detail = await readDetail({ file: sampleDxf() });
  const keys = new Map(detail.parts.map((part) => [part.key, { Concrete: "structure", Insulation: "insulation", Membrane: "membrane", Gravel: "covering", Metal: "metal" }[part.layer]]));
  const findings = measured(detail, { roles: Object.fromEntries(keys), limits: { upstand: { min: 150, source: "Sample source" } }, inside: [900, -150], outside: [900, 700] });
  return { layers: sampleShapes().areas.length, findings };
}
$f_fbdbac86$, 'UTF8'), 12743, 'fbdbac8611fdbdba62e57326b8410dc6f9b5e809fa367a6a4371173a5e73976a', true),
  ('scripts/detail.js', convert_to($f_655fe8be$import { readFile } from "node:fs/promises";
import { areaOf, boxOf, distance, isInside, jointOf, placeIn, pointsOf, round, roundPoint, stretches, thicknessesOf, toShape } from "/workspace/skills/detail-review/scripts/geometry.js";
import { shapesOfDxf } from "/workspace/skills/detail-review/scripts/dxf.js";
import { shapesOfPdf } from "/workspace/skills/detail-review/scripts/pdf.js";
import { shapesOfArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";
import { sampleDxf } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const TO_MILLIMETRES = { mm: 1, cm: 10, m: 1000 };
const SAME_THICKNESS = 0.03;
const LETTER = 0.55;
const LINE = 1.5;
const NUMBER_ONLY = /^\d{1,2}$/;
const LONGEST_LABEL = 80;
const NEAR_JOINT = 50;
const MOST = 80;
const UNITS = [1, 10, 1000];

const amount = (written, unitName) => Number((/^\d{1,3}(\.\d{3})+$/.test(written) && unitName === "mm" ? written.replaceAll(".", "") : written.replace(",", "."))) * TO_MILLIMETRES[unitName];
const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const NOT_A_THICKNESS = /(?:\be|\ba|λ|lambda|\bU|\bR'?w?|Achsabstand|Abstand|Raster|spacing|centres|centers|max\.?|mind?\.?|≥|≤|>|<)\s*[:=]?\s*$/i;

/** The thickness a label names, in millimetres: "18 cm", "d = 0,18 m", "2 x 8 cm", "10+8 cm", "18-20 cm". Null where it names none or several. */
export function thicknessNamed(text) {
  const found = [];
  const pattern = new RegExp(String.raw`(?:(\d)\s*[x×]\s*)?(${NUMBER})((?:\s*\+\s*${NUMBER})*)(?:\s*(?:-|–|bis|to)\s*(${NUMBER}))?\s*(mm|cm|m)(?![\p{L}\d²³/])`, "gu");
  for (const match of text.matchAll(pattern)) {
    const [whole, times, one, more, upTo, unitName] = match;
    const before = text.slice(0, match.index);
    if (NOT_A_THICKNESS.test(before) || /[\d.,/x×⌀Ø]\s*$/.test(before)) continue;
    const mm = (times ? Number(times) : 1) * [one, ...more.split("+").filter((part) => part.trim())].reduce((sum, part) => sum + amount(part.trim(), unitName), 0);
    found.push({ mm: round(mm, 2), ...(upTo ? { to: round(amount(upTo, unitName), 2) } : {}), written: whole.trim() });
  }
  return found.length === 1 ? found[0] : null;
}

export const fits = (drawn, named) => {
  if (!drawn || !named) return false;
  const [low, high] = [named.mm, named.to ?? named.mm];
  const near = (mm) => mm >= low * (1 - SAME_THICKNESS) - 0.5 && mm <= high * (1 + SAME_THICKNESS) + 0.5;
  return near(drawn.mm) || (drawn.from !== undefined && near(drawn.from) && near(drawn.to));
};

function boxOfText({ text, at, size, anchor: [across, up] = [0, 0], wide, turned = 0 }) {
  const rows = text.split("\n");
  const [width, height] = [wide ?? Math.max(...rows.map((row) => row.length)) * size * LETTER, size + (rows.length - 1) * size * LINE];
  const [left, low] = [(-across * width) / 2, up ? (-up * height) / 2 : size - height];
  const angle = (turned * Math.PI) / 180;
  return [[left, low], [left + width, low], [left + width, low + height], [left, low + height]].map(([x, y]) => [at[0] + x * Math.cos(angle) - y * Math.sin(angle), at[1] + x * Math.sin(angle) + y * Math.cos(angle)]);
}

/** Single lines of text that stand under each other become one note, as a build-up list is drawn. */
function notesFrom(texts) {
  const notes = [];
  for (const one of [...texts].sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0])) {
    const above = one.tip || one.text.includes("\n") ? null : notes.find((other) => !other.tip && !other.turned && !one.turned && Math.abs(other.size - one.size) < 0.1 * one.size && Math.abs(other.at[0] - one.at[0]) < 0.6 * one.size && other.last - one.at[1] > 0.8 * one.size && other.last - one.at[1] < 2.2 * one.size);
    if (above && (above.anchor?.[1] ?? 0) === (one.anchor?.[1] ?? 0)) { above.text += `\n${one.text}`; above.ids.push(one.id); above.last = one.at[1]; above.box = boxOf([...above.box, ...boxOfText(one)]); above.box = [[above.box[0], above.box[1]], [above.box[2], above.box[1]], [above.box[2], above.box[3]], [above.box[0], above.box[3]]]; } else notes.push({ ...one, ids: [one.id], last: one.text.includes("\n") ? -Infinity : one.at[1], box: boxOfText(one) });
  }
  return notes.map(({ last, ...one }) => one);
}

/** Follows the line that begins at a note to its far end, and answers the way it takes. */
function leaderOf(note, lines) {
  const reach = 1.2 * note.size;
  const shape = { corners: note.box };
  let best = null;
  for (const line of lines) for (const points of [line.points, [...line.points].reverse()]) {
    const near = toShape(points[0], shape);
    if (near <= reach && toShape(points.at(-1), shape) > 2 * reach && (!best || near < best.near)) best = { near, points, used: [line] };
  }
  if (!best) return null;
  for (let step = 0; step < 4; step += 1) {
    const end = best.points.at(-1);
    const next = lines.filter((line) => !best.used.includes(line)).flatMap((line) => [line.points, [...line.points].reverse()].map((points) => ({ line, points }))).filter(({ points }) => distance(points[0], end) < 0.05 * note.size);
    if (next.length !== 1) break;
    best = { ...best, points: [...best.points, ...next[0].points.slice(1)], used: [...best.used, next[0].line] };
  }
  return best;
}

const smallestAround = (areas, point) => areas.filter((area) => toShape(point, area) < 0.5).sort((a, b) => Number(isInside(point, b)) - Number(isInside(point, a)) || areaOf(a) - areaOf(b))[0];

function label(areas, notes, lines) {
  const taken = new Set();
  for (const note of notes.filter(({ text }) => !NUMBER_ONLY.test(text))) {
    const leader = note.tip ? { points: [note.at, note.tip], used: [] } : leaderOf(note, lines);
    const tip = leader?.points.at(-1);
    if (tip) { note.tip = roundPoint(tip); for (const line of leader.used) taken.add(line.id); }
    const rows = note.text.split("\n").filter((row) => row.trim());
    const way = leader ? leader.points.slice(1).flatMap((point, index) => areas.flatMap((area) => stretches([leader.points[index], point], area).map(([from]) => ({ area, from: index * 1e6 + from })))) : [];
    const crossed = [...new Set(way.sort((a, b) => a.from - b.from).map(({ area }) => area))];
    const reached = tip && smallestAround(areas, tip);
    if (reached && !crossed.includes(reached)) crossed.push(reached);
    const about = (area, text) => { (area.labels ??= []).push({ text, note: note.ids[0], named: text.length <= LONGEST_LABEL ? thicknessNamed(text) : null }); note.parts = [...new Set([...(note.parts ?? []), area])]; };
    if (rows.length > 1 && crossed.length === rows.length) {
      const wrong = (order) => rows.reduce((sum, row, index) => { const named = thicknessNamed(row); return sum + (named && !order[index].thicknesses.some((one) => fits(one, named)) ? 1 : 0); }, 0);
      const topFirst = [...crossed].sort((a, b) => boxOf(b.corners)[3] - boxOf(a.corners)[3]);
      const orders = [topFirst, crossed, [...crossed].reverse()].sort((a, b) => wrong(a) - wrong(b));
      rows.forEach((row, index) => about(orders[0][index], row));
    } else if (rows.length > 1 && crossed.length > 1) note.unassigned = { rows: rows.length, layers: crossed.length };
    else {
      const inside = tip ? reached : smallestAround(areas, [(note.box[0][0] + note.box[2][0]) / 2, (note.box[0][1] + note.box[2][1]) / 2]);
      if (inside) about(inside, note.text.replaceAll("\n", " "));
    }
  }
  return taken;
}

/** A closed outline without a hatch is an area too, unless it only edges a hatch or frames others. */
function outlinesAsAreas(outlines, areas) {
  const boxes = [...areas.map(({ corners: own }) => boxOf(own))];
  const holds = (a, b, room) => a[0] <= b[0] + room && a[1] <= b[1] + room && a[2] >= b[2] - room && a[3] >= b[3] - room;
  return [...outlines].sort((a, b) => areaOf({ corners: a.points }) - areaOf({ corners: b.points })).flatMap(({ points, closed, ...one }) => {
    const box = boxOf(points);
    if (areaOf({ corners: points }) <= 1 || boxes.some((other) => holds(box, other, 0.5))) return [];
    boxes.push(box);
    return [{ ...one, corners: points.slice(0, -1), holes: [], fill: "", outlined: true }];
  });
}

const corners = ([left, low, right, high]) => [[left, low], [right, high]];

/** Drawings that lie apart in one file, so that a sheet with several details is not read as one. */
export function groupsOf(areas, near) {
  const groups = areas.map((area) => ({ box: boxOf(pointsOf(area)), areas: [area] }));
  const [left, low, right, high] = boxOf(areas.flatMap(pointsOf));
  const apart = near ?? 0.04 * Math.max(right - left, high - low);
  const touch = ({ box: a }, { box: b }) => a[0] - apart < b[2] && a[2] + apart > b[0] && a[1] - apart < b[3] && a[3] + apart > b[1];
  for (let index = 0; index < groups.length;) {
    const next = groups.findIndex((other, at) => at > index && touch(groups[index], other));
    if (next < 0) { index += 1; continue; }
    const [other] = groups.splice(next, 1);
    groups[index] = { box: boxOf([...corners(groups[index].box), ...corners(other.box)]), areas: [...groups[index].areas, ...other.areas] };
    index = 0;
  }
  return groups;
}

/** What the labels say about the scale: how many times larger the named layers are than the drawn ones, where at least two agree. */
function saidByLabels(parts) {
  const ratios = parts.flatMap(({ labels = [], thicknesses }) => labels.filter(({ named }) => named && !named.to && thicknesses.length).map(({ named }) => named.mm / thicknesses[0].mm));
  const agreeing = (ratio) => ratios.filter((one) => Math.abs(one / ratio - 1) <= SAME_THICKNESS).length;
  const best = [...ratios].sort((a, b) => agreeing(b) - agreeing(a))[0];
  return best && agreeing(best) >= 2 && agreeing(best) > agreeing(1) ? { times: round(best, 3), agreeing: agreeing(best), of: ratios.length } : null;
}

/**
 * A 2D detail in millimetres, y upwards, from what a reader found.
 * parts   the drawn areas: { key, id, layer, fill, corners, holes, thicknesses, labels }; `thicknesses[0]` is the thickness of the layer
 * lines   every other line: { key, id, layer, points }
 * notes   the texts, with the parts they name and the `tip` of their line
 * `within` [left, low, right, high] in millimetres reads one of several drawings in a file.
 */
export function assembled({ shapes, ...source }, { within } = {}) {
  const here = (shape) => !within || pointsOf(shape.text ? { points: [shape.at] } : shape.dimension ? { points: [shape.from] } : shape).some(([x, y]) => x >= within[0] && x <= within[2] && y >= within[1] && y <= within[3]);
  const own = shapes.filter(here);
  const areas = own.filter((one) => one.corners && areaOf(one) > 1);
  const outlined = outlinesAsAreas(own.filter((one) => one.closed && !one.round && one.points.length > 3), areas);
  const parts = [...areas, ...outlined].map((one) => ({ ...one, thicknesses: thicknessesOf(one) }));
  parts.sort((a, b) => boxOf(b.corners)[3] - boxOf(a.corners)[3] || boxOf(a.corners)[0] - boxOf(b.corners)[0]).forEach((part, index) => { part.key = `P${index + 1}`; });
  const taken = new Set(outlined.map(({ id }) => id));
  const lines = own.filter((one) => one.points && one.points.length > 1 && !taken.has(one.id)).map((one, index) => ({ ...one, key: `L${index + 1}` }));
  const notes = notesFrom(own.filter(({ text }) => text)).map((one, index) => ({ ...one, key: `T${index + 1}` }));
  const leaders = label(parts, notes, lines.filter(({ closed, round: bent }) => !closed && !bent));
  const doubt = saidByLabels(parts);
  return {
    ...source, parts, lines: lines.filter(({ id }) => !leaders.has(id)), leaders: lines.filter(({ id }) => leaders.has(id)), notes, dimensions: own.filter(({ dimension }) => dimension),
    box: parts.length ? boxOf(parts.flatMap(pointsOf)) : boxOf(own.flatMap((one) => (one.at ? [one.at] : pointsOf(one)))),
    drawings: parts.length > 1 ? groupsOf(parts).map(({ box, areas }) => ({ within: box.map(Math.round), parts: areas.length })) : [],
    ...(doubt ? { doubt } : {}),
  };
}

/**
 * Reads a detail. `source` is one of
 *   { file: "/workspace/in/detail.dxf", millimetres, within }    `millimetres` per drawing unit, only where the file does not say it
 *   { file: "/workspace/in/detail.pdf", page, scale, within }    `scale` 10 for 1:10, only where the page does not name one
 *   { read, drawing: "D-04", scale, within }                     a detail, worksheet or section of the open Archicad model
 */
export async function readDetail({ file, read, within, ...options }) {
  if (read) return assembled(await shapesOfArchicad(read, options), { within });
  const bytes = typeof file === "string" ? new Uint8Array(await readFile(file)) : file;
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (start.includes("%PDF-")) return assembled(await shapesOfPdf(bytes, options), { within });
  const found = shapesOfDxf(bytes, options);
  if (found.millimetres) return assembled(found, { within });
  const tried = UNITS.map((millimetres) => { const detail = assembled(shapesOfDxf(bytes, { millimetres }), { within }); return { detail, agree: detail.parts.flatMap(({ labels = [], thicknesses }) => labels.filter(({ named }) => fits(thicknesses[0], named))).length }; }).sort((a, b) => b.agree - a.agree);
  if (tried[0].agree > tried[1].agree) return { ...tried[0].detail, unitFrom: "labels" };
  const [left, low, right, high] = tried.find(({ detail }) => detail.millimetres === 1).detail.box;
  throw new Error(`The file does not say its unit, and its labels do not settle it. The drawing is ${round(right - left, 3)} x ${round(high - low, 3)} units. Ask, and give millimetres (1 for mm, 10 for cm, 1000 for m).`);
}

export const partOf = (detail, key) => {
  const found = [...detail.parts, ...detail.lines].find((one) => one.key === key || one.id === key);
  if (!found) throw new Error(`There is no part ${key}. There are ${detail.parts.map((one) => one.key).join(", ")}.`);
  return found;
};

/** What a straight cut from one point to another passes through, in its order: the build-up at that place. */
export function cutThrough(detail, from, to) {
  const found = detail.parts.flatMap((part) => stretches([from, to], part).map(([begin, end]) => ({ part: part.key, from: round(begin), to: round(end), mm: round(end - begin) }))).sort((a, b) => a.from - b.from || a.to - b.to);
  let reached = found[0]?.from ?? 0;
  return found.flatMap((one) => { const space = one.from - reached; reached = Math.max(reached, one.to); return space > 0.5 ? [{ part: null, from: round(one.from - space), to: one.from, mm: round(space) }, one] : [one]; });
}

/** Where parts touch or nearly touch. */
export function jointsOf(detail, near = NEAR_JOINT) {
  const joints = [];
  detail.parts.forEach((first, index) => {
    const box = boxOf(first.corners);
    for (const second of detail.parts.slice(index + 1)) {
      const other = boxOf(second.corners);
      if (box[0] - near > other[2] || box[2] + near < other[0] || box[1] - near > other[3] || box[3] + near < other[1]) continue;
      const joint = jointOf(first, second);
      if (joint.gap <= near) joints.push({ parts: [first.key, second.key], ...joint });
    }
  });
  return joints;
}

const sizeOf = (one) => (one ? { mm: one.mm, ...(one.from === undefined ? {} : { from: one.from, to: one.to }) } : null);

/** The detail short enough to read: layers with drawn and named thickness, texts, joints, and what could not be read. */
export function overview(detail) {
  const { parts, lines, notes, dimensions, drawings, unread, skipped, unitFrom, page, window, doubt, box } = detail;
  return {
    from: window ? `${window.type} ${window.number} ${window.name}`.trim() : page ? `page ${page.number} at 1:${page.scale}` : "DXF", unitFrom, size: [round(box[2] - box[0], 0), round(box[3] - box[1], 0)],
    parts: parts.slice(0, MOST).map(({ key, layer, fill, thicknesses, labels = [], corners }) => ({ key, layer, fill, thickness: sizeOf(thicknesses[0]), ...(thicknesses.length > 1 ? { also: thicknesses.slice(1, 4).map(sizeOf) } : {}), at: roundPoint(placeIn({ corners, holes: [] })), labels: labels.map(({ text, named }) => ({ text, ...(named ? { names: named.to ? [named.mm, named.to] : named.mm } : {}) })) })),
    ...(parts.length > MOST ? { morePartsNotListed: parts.length - MOST } : {}),
    texts: notes.map(({ key, text, tip, parts: about = [], unassigned }) => ({ key, text, ...(tip ? { tip } : {}), about: about.map((one) => one.key), ...(unassigned ? { unassigned } : {}) })),
    dimensions: dimensions.map(({ measured, written, at }) => ({ measured: round(measured), ...(written ? { written } : {}), at: roundPoint(at) })),
    joints: jointsOf(detail).slice(0, MOST), lines: lines.length,
    ...(drawings.length > 1 ? { drawings } : {}), ...(Object.keys(unread).length ? { unread } : {}), ...(skipped ? { hiddenOnLayersOrPaper: skipped } : {}),
    ...(doubt ? { doubt: `${doubt.agreeing} of ${doubt.of} labels name ${doubt.times} times what is drawn: the ${page ? "scale" : "unit"} may be wrong. Ask before measuring.` } : {}),
  };
}

export default async function () {
  const detail = await readDetail({ file: sampleDxf() });
  return { ...overview(detail), cut: cutThrough(detail, [500, 600], [500, -50]) };
}
$f_655fe8be$, 'UTF8'), 17167, '655fe8be8c28b0cdc713657c26ed5a5af323f3a76d80f5f621e4cc65d9e5e763', true),
  ('scripts/dxf.js', convert_to($f_84e73afa$import { readFile } from "node:fs/promises";
import { along, arcPoints, bentSide, boxOf, distance, isInside, movedShape, signedArea } from "/workspace/skills/detail-review/scripts/geometry.js";
import { sampleDxf } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const MILLIMETRES = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100 };
const TURN = Math.PI / 180;
const POINTS = { LINE: [10, 11], LWPOLYLINE: [10], VERTEX: [10], TEXT: [10, 11], ATTRIB: [10, 11], MTEXT: [10], CIRCLE: [10], ARC: [10], INSERT: [10], LEADER: [10], DIMENSION: [10, 11, 13, 14], SOLID: [10, 11, 12, 13] };
const SILENT = new Set(["VIEWPORT", "ATTDEF", "SEQEND", "VERTEX", "POINT", "ENDBLK"]);

const number = (value) => Number.parseFloat(value);
const first = (tags, code) => tags.find((tag) => tag[0] === code)?.[1];
const value = (tags, code, otherwise = 0) => { const found = first(tags, code); return found === undefined ? otherwise : number(found); };
const pairAt = (tags, index) => [number(tags[index][1]), number(tags[index + 1][1])];
const pairs = (tags, code) => tags.flatMap((tag, index) => (tag[0] === code && tags[index + 1]?.[0] === code + 10 ? [pairAt(tags, index)] : []));

function decoded(bytes) {
  const plain = new TextDecoder("windows-1252").decode(bytes);
  if (plain.startsWith("AutoCAD Binary DXF")) throw new Error("This is a binary DXF. Ask for the file saved as ASCII DXF.");
  if (/^AC10\d\d/.test(plain)) throw new Error("This is a DWG, and there is no reader for DWG here. Ask for the drawing exported as DXF (2007 or later).");
  const version = Number(/\$ACADVER\s+1\s+AC(\d+)/.exec(plain)?.[1] ?? 1009);
  const page = /\$DWGCODEPAGE\s+3\s+ANSI_(\d+)/i.exec(plain)?.[1];
  const label = version >= 1021 ? "utf-8" : /^125\d$/.test(page ?? "") ? `windows-${page}` : "windows-1252";
  return { text: label === "windows-1252" ? plain : new TextDecoder(label).decode(bytes), utf8: version >= 1021 };
}

/** The tags of a DXF, section by section, each entity with the place of its tags, so that a changed file keeps all the rest. */
export function parseDxf(bytes) {
  const { text, utf8 } = decoded(bytes);
  const rows = text.split(/\r\n|\n|\r/);
  const tags = [];
  for (let index = 0; index + 1 < rows.length; index += 2) {
    const code = Number.parseInt(rows[index], 10);
    if (Number.isNaN(code)) throw new Error(`This is not a readable DXF: line ${index + 1} holds no group code.`);
    tags.push([code, rows[index + 1]]);
  }
  const records = [];
  let section = null;
  let block = null;
  tags.forEach(([code, content], index) => {
    if (code !== 0) return;
    const type = content.trim();
    if (records.length) records.at(-1).end = index;
    if (type === "SECTION") section = tags[index + 1]?.[1].trim();
    records.push({ type, section, start: index, end: tags.length, block });
    if (type === "BLOCK") { block = records.at(-1); }
    if (type === "ENDBLK") block = null;
    if (type === "ENDSEC") section = null;
  });
  for (const one of records) one.tags = tags.slice(one.start + 1, one.end);
  if (!records.some((one) => one.section === "ENTITIES")) throw new Error("This DXF holds no drawing.");
  return { tags, records, utf8, crlf: text.includes("\r\n") };
}

export function plainText(raw) {
  return raw
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/%%c/gi, "⌀").replace(/%%d/gi, "°").replace(/%%p/gi, "±").replace(/%%[uo]/gi, "")
    .replace(/\\\\/g, "\u0001").replace(/\\P/g, "\n").replace(/\\~/g, " ")
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, (_, over, under) => (under.trim() ? `${over}/${under}` : over))
    .replace(/\\[fFHCcTQWAp][^;\\{}]*;/g, "").replace(/\\[LlOoKk]/g, "").replace(/(?<!\\)[{}]/g, "").replace(/\\([{}])/g, "$1")
    .replaceAll("\u0001", "\\").split("\n").map((line) => line.replace(/\s+/g, " ").trim()).join("\n").trim();
}

const longText = (tags, last = 1) => tags.filter(([code]) => code === 3 || code === last).map(([, content]) => content).join("");

function bent(corners, closed) {
  const points = corners.flatMap(({ point, bulge }, index) => {
    const next = corners[index + 1] ?? (closed ? corners[0] : null);
    return next ? bentSide(point, next.point, 4 * Math.atan(bulge)) : [point];
  });
  return points;
}

function vertices(tags) {
  const corners = [];
  tags.forEach((tag, index) => {
    if (tag[0] === 10) corners.push({ point: pairAt(tags, index), bulge: 0 });
    if (tag[0] === 42 && corners.length) corners.at(-1).bulge = number(tag[1]);
  });
  return corners;
}

/** The boundary rings of a hatch, and the places of their points among its tags. */
function hatchRings(tags) {
  const rings = [];
  const places = [];
  let bends = false;
  let at = tags.findIndex(([code]) => code === 91);
  const count = at < 0 ? 0 : number(tags[at][1]);
  const next = (code) => { while (at < tags.length && tags[at][0] !== code) at += 1; at += 1; return number(tags[at - 1]?.[1] ?? "0"); };
  const point = (code, moves = true) => { next(code); if (moves) places.push(at - 1); return pairAt(tags, at - 1); };
  at += 1;
  for (let path = 0; path < count && at < tags.length; path += 1) {
    const flags = next(92);
    if (flags & 2) {
      const bulges = next(72);
      next(73);
      const corners = Array.from({ length: next(93) }, () => ({ point: point(10), bulge: bulges ? next(42) : 0 }));
      rings.push(bent(corners, true));
      continue;
    }
    let ring = [];
    for (let edge = next(93); edge > 0; edge -= 1) {
      const kind = next(72);
      let points;
      if (kind !== 1) bends = true;
      if (kind === 1) points = [point(10), point(11)];
      else if (kind === 2 || kind === 3) {
        const centre = point(10);
        const axis = kind === 3 ? point(11, false) : [1, 0];
        const size = next(40);
        const [from, to] = [next(50) * TURN, next(51) * TURN];
        const sense = next(73) ? 1 : -1;
        const end = to <= from ? to + 2 * Math.PI : to;
        points = arcPoints(centre, kind === 3 ? Math.hypot(...axis) : size, sense * from, sense * end, kind === 3 ? size : 1, Math.atan2(axis[1], axis[0]));
      } else {
        next(94); next(73); next(74); next(95);
        points = Array.from({ length: next(96) }, () => point(10));
      }
      if (ring.length && distance(ring.at(-1), points.at(-1)) < distance(ring.at(-1), points[0])) points.reverse();
      else if (ring.length === 2 && distance(ring[0], points[0]) < distance(ring[1], points[0])) ring.reverse();
      ring = ring.length ? [...ring, ...points.slice(1)] : points;
    }
    if (distance(ring[0], ring.at(-1)) < 1e-6) ring.pop();
    rings.push(ring);
  }
  return { rings: rings.filter((ring) => ring.length > 2), places, bends };
}

/** Rings sorted into areas: a ring inside another is a hole in it. */
export function areasFrom(rings) {
  const areas = [];
  for (const ring of [...rings].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))) {
    const around = areas.find((area) => ring.every((corner, index) => isInside(along(corner, ring[(index + 1) % ring.length], 0.5), { corners: area.corners })));
    if (around) around.holes.push(ring); else areas.push({ corners: ring, holes: [] });
  }
  return areas;
}

function drawn(type, tags, following) {
  const at = pairs(tags, 10);
  if (type === "LINE") return [{ points: [at[0], pairs(tags, 11)[0]] }];
  if (type === "LWPOLYLINE" || type === "POLYLINE") {
    const corners = type === "LWPOLYLINE" ? vertices(tags) : following.filter((one) => one.type === "VERTEX").map((one) => ({ point: pairs(one.tags, 10)[0], bulge: value(one.tags, 42) }));
    const closed = (value(tags, 70) & 1) === 1;
    const width = value(tags, 43) || value(tags, 40);
    const points = bent(corners, closed);
    return points.length > 1 ? [{ points: closed ? [...points, points[0]] : points, ...(closed ? { closed } : {}), ...(width ? { width } : {}) }] : [];
  }
  if (type === "ARC") { const [from, to] = [value(tags, 50) * TURN, value(tags, 51) * TURN]; return [{ points: arcPoints(at[0], value(tags, 40), from, to <= from ? to + 2 * Math.PI : to), round: true }]; }
  if (type === "CIRCLE") return [{ points: arcPoints(at[0], value(tags, 40), 0, 2 * Math.PI), closed: true, round: true }];
  if (type === "ELLIPSE") { const axis = pairs(tags, 11)[0]; return [{ points: arcPoints(at[0], Math.hypot(...axis), value(tags, 41), value(tags, 42), value(tags, 40), Math.atan2(axis[1], axis[0])), round: true }]; }
  if (type === "SPLINE") return [{ points: pairs(tags, 11).length > 1 ? pairs(tags, 11) : at, round: true }];
  if (type === "SOLID") { const [a, b, c, d] = [10, 11, 12, 13].map((code) => pairs(tags, code)[0]); return [{ corners: [a, b, d ?? c, c], holes: [], fill: "SOLID" }]; }
  if (type === "HATCH") { const fill = value(tags, 70) ? "SOLID" : (first(tags, 2) ?? "").trim(); const { rings, bends } = hatchRings(tags); return areasFrom(rings).map((area) => ({ ...area, fill, ...(bends ? { round: true } : {}) })); }
  if (type === "TEXT" || type === "ATTRIB") { const aligned = value(tags, 72) || value(tags, 73) ? pairs(tags, 11)[0] : null; return [{ text: plainText(first(tags, 1) ?? ""), at: aligned ?? at[0], size: value(tags, 40), turned: value(tags, 50), anchor: [value(tags, 72) % 3, value(tags, 73) > 1 ? value(tags, 73) - 1 : 0] }]; }
  if (type === "MTEXT") { const place = value(tags, 71, 1) - 1; return [{ text: plainText(longText(tags)), at: at[0], size: value(tags, 40), turned: value(tags, 50), anchor: [place % 3, 2 - Math.floor(place / 3)] }]; }
  if (type === "LEADER") return [{ points: at, leader: true, note: first(tags, 340)?.trim() }];
  if (type === "MULTILEADER" || type === "MLEADER") {
    const from = tags.findIndex(([, content]) => content.trim() === "LEADER_LINE{");
    const place = pairs(tags, 12)[0] ?? at[0];
    return [{ text: plainText(first(tags, 304) ?? ""), at: place, size: value(tags, 41) || value(tags, 44), ...(from >= 0 ? { tip: pairs(tags.slice(from), 10)[0] } : {}) }];
  }
  if (type === "DIMENSION") {
    const [from, to] = [pairs(tags, 13)[0], pairs(tags, 14)[0]];
    if (!from || !to || (value(tags, 70) & 7) > 1) return [];
    const turned = value(tags, 50) * TURN;
    const straight = (value(tags, 70) & 7) === 1;
    const text = plainText(first(tags, 1) ?? "");
    return [{ dimension: true, from, to, measured: straight ? distance(from, to) : Math.abs((to[0] - from[0]) * Math.cos(turned) + (to[1] - from[1]) * Math.sin(turned)), written: text && text !== "<>" ? text : null, at: pairs(tags, 11)[0] ?? at[0] }];
  }
  return null;
}

const mapped = (one, move, size) => ({ ...movedShape(one, move), ...Object.fromEntries(["size", "width", "measured"].filter((key) => one[key]).map((key) => [key, one[key] * size])) });

/**
 * The areas, lines, texts and dimensions of a DXF in millimetres.
 * `millimetres` says how many millimetres one unit of the drawing has, where its header does not.
 */
export function shapesOfDxf(bytes, { millimetres } = {}) {
  const file = parseDxf(bytes);
  const unitCode = Number(/^\d+$/.exec(file.tags[file.tags.findIndex(([code, content]) => code === 9 && content.trim() === "$INSUNITS") + 1]?.[1].trim() ?? "")?.[0] ?? 0);
  const stated = file.tags.some(([code, content]) => code === 9 && content.trim() === "$INSUNITS") ? MILLIMETRES[unitCode] : undefined;
  const factor = millimetres ?? stated;
  const hidden = new Set(file.records.filter(({ type, section }) => type === "LAYER" && section === "TABLES").filter(({ tags }) => value(tags, 62, 7) < 0 || (value(tags, 70) & 1)).map(({ tags }) => first(tags, 2).trim()));
  const blocks = new Map(file.records.filter(({ type }) => type === "BLOCK").map((one) => [first(one.tags, 2)?.trim().toUpperCase(), { base: pairs(one.tags, 10)[0] ?? [0, 0], records: file.records.filter(({ block }) => block === one) }]));
  const shapes = [];
  const unread = {};
  let skipped = 0;

  const read = (records, move, size, inherited, inBlock, depth) => records.forEach((record, index) => {
    const { type, tags } = record;
    if (SILENT.has(type) || type === "ENDSEC") return;
    const own = (first(tags, 8) ?? "0").trim();
    const layer = own === "0" && inherited ? inherited : own;
    if (hidden.has(layer) || value(tags, 60) === 1 || (!inBlock && value(tags, 67) === 1)) { if (type !== "ATTRIB") skipped += 1; return; }
    const id = (first(tags, 5) ?? "").trim() || `${type}-${record.start}`;
    const mirrored = value(tags, 230, 1) < 0 && type !== "LINE" && type !== "MTEXT";
    const place = mirrored ? ([x, y]) => move([-x, y]) : move;
    if (type === "INSERT") {
      const block = blocks.get((first(tags, 2) ?? "").trim().toUpperCase());
      if (!block || depth > 7) return;
      const [origin, angle, across, up] = [pairs(tags, 10)[0], value(tags, 50) * TURN, value(tags, 41, 1), value(tags, 42, 1)];
      const inside = ([x, y]) => { const [u, v] = [(x - block.base[0]) * across, (y - block.base[1]) * up]; return place([origin[0] + u * Math.cos(angle) - v * Math.sin(angle), origin[1] + u * Math.sin(angle) + v * Math.cos(angle)]); };
      read(block.records, inside, size * Math.abs(up), layer, inBlock ?? id, depth + 1);
      return;
    }
    let following = [];
    if (type === "POLYLINE") { const end = records.findIndex((one, other) => other > index && one.type === "SEQEND"); following = records.slice(index + 1, end); }
    const found = drawn(type, tags, following);
    if (!found) { unread[type] = (unread[type] ?? 0) + 1; return; }
    found.forEach((one, part) => shapes.push({ ...mapped(one, place, size), id: part ? `${id}#${part}` : id, layer, ...(inBlock ? { locked: inBlock } : mirrored ? { locked: "mirrored" } : {}) }));
  });
  const scale = factor ?? 1;
  read(file.records.filter(({ section, block, type }) => section === "ENTITIES" && !block && type !== "SECTION"), ([x, y]) => [x * scale, y * scale], scale, null, null, 0);
  return { shapes, unread, skipped, millimetres: factor ?? null, unitFrom: millimetres ? "given" : factor ? "file" : null, file };
}

function encoded(text, utf8) {
  if (utf8) return new TextEncoder().encode(text);
  const safe = text.replace(/[^\n\r\t -~\u00a0-\u00ff]/g, (sign) => `\\U+${sign.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
  return Uint8Array.from(safe, (sign) => sign.charCodeAt(0));
}

/**
 * The same DXF with some of it changed; every other tag stays as it was.
 * moves   Map of entity id to a function from a point in millimetres to its new place
 * texts   Map of entity id to its new text
 * remove  Set of entity ids
 * add     { layer, like, shapes: [{ points | circle: {at, radius} | text, at, size }] } in millimetres; `like` is the id of a text whose style new texts take
 */
export function changedDxf(bytes, millimetres, { moves = new Map(), texts = new Map(), remove = new Set(), add } = {}) {
  const file = parseDxf(bytes);
  const out = file.tags.map((tag) => [...tag]);
  const gone = new Set();
  const written = (amount) => String(Math.round((amount / millimetres) * 1e8) / 1e8);
  const seen = new Set();
  for (const record of file.records) {
    if (record.section !== "ENTITIES") continue;
    const id = (first(record.tags, 5) ?? "").trim() || `${record.type}-${record.start}`;
    if (remove.has(id)) { seen.add(id); for (let index = record.start; index < record.end; index += 1) gone.add(index); continue; }
    if (moves.has(id)) {
      seen.add(id);
      const members = record.type === "POLYLINE" ? file.records.slice(file.records.indexOf(record) + 1, file.records.findIndex((one) => one.start > record.start && one.type === "SEQEND")) : [record];
      for (const one of members) {
        const places = one.type === "HATCH" ? hatchRings(one.tags).places : one.tags.flatMap(([code], index) => ((POINTS[one.type] ?? []).includes(code) && one.tags[index + 1]?.[0] === code + 10 ? [index] : []));
        for (const index of places) {
          const target = one.start + 1 + index;
          const [x, y] = moves.get(id)(pairAt(out, target).map((amount) => amount * millimetres));
          out[target][1] = written(x); out[target + 1][1] = written(y);
        }
      }
    }
    if (texts.has(id)) {
      seen.add(id);
      const code = record.type.includes("LEADER") ? 304 : 1;
      const spots = record.tags.flatMap(([own], index) => (own === code || (record.type === "MTEXT" && own === 3) ? [record.start + 1 + index] : []));
      const before = spots.map((index) => out[index][1]).join("");
      const style = record.type === "TEXT" ? "" : /^(\{?(\\[fFHCcTQWAp][^;\\{}]*;|\\[LOK])*)/.exec(before)[1];
      const words = texts.get(id).replace(/\\/g, "\\\\").replace(/\n/g, record.type === "TEXT" ? " " : "\\P");
      out[spots.at(-1)][1] = `${style}${words}${style.startsWith("{") ? "}" : ""}`;
      spots.slice(0, -1).forEach((index) => gone.add(index));
    }
  }
  const missing = [...moves.keys(), ...texts.keys(), ...remove].filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`Not in the open part of this DXF, so it cannot be changed here: ${missing.join(", ")}. What stands in a block has to be changed in the block.`);

  const extra = new Map();
  if (add?.shapes.length) {
    const handles = file.tags.filter(([code]) => code === 5 || code === 105).map(([, content]) => Number.parseInt(content, 16)).filter(Number.isFinite);
    let last = Math.max(0, ...handles, ...file.tags.flatMap(([code, content], index) => (code === 9 && content.trim() === "$HANDSEED" ? [Number.parseInt(file.tags[index + 1][1], 16)] : [])));
    const modern = handles.length > 0;
    const handle = () => { last += 1; return last.toString(16).toUpperCase(); };
    const entities = file.records.filter(({ section, type, block }) => section === "ENTITIES" && !block && !["SECTION", "ENDSEC"].includes(type));
    const owner = entities.map(({ tags }) => first(tags.slice(0, tags.findIndex(([code]) => code === 100) + 1), 330)).find(Boolean);
    const head = (type, kinds) => [[0, type], ...(modern ? [[5, handle()], ...(owner ? [[330, owner]] : []), [100, "AcDbEntity"]] : []), [8, add.layer], ...(modern ? [[100, kinds]] : [])];
    const coordinates = (code, [x, y]) => [[code, written(x)], [code + 10, written(y)], [code + 20, "0"]];
    const model = add.like && file.records.find(({ section, tags }) => section === "ENTITIES" && first(tags, 5)?.trim() === add.like);
    const style = model ? [[7], [62], ...(model.type === "TEXT" ? [[41], [51]] : [])].flatMap(([code]) => { const own = first(model.tags, code); return own === undefined ? [] : [[code, own]]; }) : [];
    const tail = add.shapes.flatMap((one) => {
      if (one.circle) return [...head("CIRCLE", "AcDbCircle"), ...coordinates(10, one.circle.at), [40, written(one.circle.radius)]];
      if (one.text) return [...head("TEXT", "AcDbText"), ...coordinates(10, one.at), [40, written(one.size)], [1, one.text.replace(/\n/g, " ")], ...style, ...(one.centred ? [[72, "1"], ...coordinates(11, one.at)] : []), ...(modern ? [[100, "AcDbText"]] : []), ...(one.centred ? [[73, "2"]] : [])];
      return one.points.slice(1).flatMap((point, index) => [...head("LINE", "AcDbLine"), ...coordinates(10, one.points[index]), ...coordinates(11, point)]);
    });
    extra.set(file.records.find(({ section, type, start }) => section === "ENTITIES" && type === "ENDSEC" && start > 0).start, tail);
    const layers = file.records.filter(({ type, section }) => type === "LAYER" && section === "TABLES");
    if (layers.length && !layers.some(({ tags }) => first(tags, 2)?.trim() === add.layer)) {
      const tableOwner = first(layers[0].tags, 330);
      extra.set(layers.at(-1).end, [[0, "LAYER"], ...(modern ? [[5, handle()], ...(tableOwner ? [[330, tableOwner]] : []), [100, "AcDbSymbolTableRecord"], [100, "AcDbLayerTableRecord"]] : []), [2, add.layer], [70, "0"], [62, "1"], [6, "CONTINUOUS"]]);
    }
    const seed = file.tags.findIndex(([code, content]) => code === 9 && content.trim() === "$HANDSEED");
    if (seed >= 0) out[seed + 1][1] = (last + 1).toString(16).toUpperCase();
  }
  const all = out.flatMap((tag, index) => [...(extra.get(index) ?? []), ...(gone.has(index) ? [] : [tag])]);
  const end = file.crlf ? "\r\n" : "\n";
  return encoded(all.map(([code, content]) => `${String(code).padStart(3)}${end}${content}`).join(end) + end, file.utf8);
}

export const readDxfFile = async (path, options) => shapesOfDxf(new Uint8Array(await readFile(path)), options);

export default async function () {
  const { shapes, unread, millimetres } = shapesOfDxf(sampleDxf());
  return { shapes: shapes.length, box: boxOf(shapes.flatMap(({ corners }) => corners ?? [])), unread, millimetres };
}
$f_84e73afa$, 'UTF8'), 20637, '84e73afaac0a1aca7eeea0f59251c2526c06d877b667d1699504d6fd33a24e17', true),
  ('scripts/geometry.js', convert_to($f_92d74561$export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const along = (a, b, share) => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
export const unit = (a) => { const size = Math.hypot(...a); return size ? [a[0] / size, a[1] / size] : [0, 0]; };
export const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
export const roundPoint = (point) => point.map((value) => round(value));

const ARC_STEP = Math.PI / 18;
const NEARLY_PARALLEL = Math.cos((8 * Math.PI) / 180);

export const sidesOf = (ring) => ring.map((corner, index) => [corner, ring[(index + 1) % ring.length]]);
export const pathSides = (points) => points.slice(1).map((point, index) => [points[index], point]);
export const outlinesOf = (shape) => (shape.corners ? [shape.corners, ...(shape.holes ?? [])] : []);
export const edgesOf = (shape) => (shape.corners ? outlinesOf(shape).flatMap(sidesOf) : pathSides(shape.points ?? []));
export const pointsOf = (shape) => (shape.corners ? outlinesOf(shape).flat() : shape.points ?? []);

/** A shape, text or dimension with every point of it sent through `move`. */
export const movedShape = (shape, move) => ({
  ...shape,
  ...(shape.corners ? { corners: shape.corners.map(move), holes: (shape.holes ?? []).map((ring) => ring.map(move)) } : {}),
  ...(shape.points ? { points: shape.points.map(move) } : {}),
  ...(shape.at ? { at: move(shape.at) } : {}), ...(shape.tip ? { tip: move(shape.tip) } : {}),
  ...(shape.from ? { from: move(shape.from), to: move(shape.to) } : {}),
});

export function boxOf(points) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  return box;
}

export const signedArea = (ring) => sidesOf(ring).reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2;
export const areaOf = (shape) => outlinesOf(shape).reduce((sum, ring, index) => sum + (index ? -1 : 1) * Math.abs(signedArea(ring)), 0);

export function isInside(point, shape) {
  let inside = false;
  for (const [a, b] of edgesOf(shape)) {
    if (a[1] > point[1] !== b[1] > point[1] && point[0] < a[0] + ((point[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
  }
  return inside;
}

export function nearestOn([a, b], point) {
  const line = minus(b, a);
  const length = dot(line, line);
  return along(a, b, length ? Math.max(0, Math.min(1, dot(minus(point, a), line) / length)) : 0);
}

export const toShape = (point, shape) => (shape.corners && isInside(point, shape) ? 0 : Math.min(...edgesOf(shape).map((side) => distance(point, nearestOn(side, point)))));

/** A place that lies in the area, as far from its edges as a coarse look finds. */
export function placeIn(shape) {
  if (!shape.corners) return shape.points[Math.floor(shape.points.length / 2)];
  const [left, low, right, high] = boxOf(shape.corners);
  const edges = edgesOf(shape);
  let best = null;
  for (let row = 1; row < 24; row += 1) for (let column = 1; column < 24; column += 1) {
    const point = [left + ((right - left) * column) / 24, low + ((high - low) * row) / 24];
    if (!isInside(point, shape)) continue;
    const room = Math.min(...edges.map((side) => distance(point, nearestOn(side, point))));
    if (!best || room > best.room + 1e-6) best = { point, room };
  }
  return best?.point ?? along(shape.corners[0], shape.corners[Math.floor(shape.corners.length / 2)], 0.5);
}

/** The points of an arc, given by centre, radius and the angles it runs through, `to` below `from` when it runs clockwise. */
export function arcPoints(centre, radius, from, to, ratio = 1, turned = 0) {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = from + ((to - from) * index) / steps;
    const [x, y] = [radius * Math.cos(angle), radius * ratio * Math.sin(angle)];
    return [centre[0] + x * Math.cos(turned) - y * Math.sin(turned), centre[1] + x * Math.sin(turned) + y * Math.cos(turned)];
  });
}

/** The points between two corners joined by an arc that turns through `angle`, counted against the clock; the end is left out. */
export function bentSide(a, b, angle) {
  if (!angle || distance(a, b) < 1e-9) return [a];
  const half = angle / 2;
  const middle = along(a, b, 0.5);
  const chord = minus(b, a);
  const off = 1 / (2 * Math.tan(half));
  const centre = [middle[0] - chord[1] * off, middle[1] + chord[0] * off];
  const from = Math.atan2(a[1] - centre[1], a[0] - centre[0]);
  return arcPoints(centre, distance(centre, a), from, from + angle).slice(0, -1);
}

function crossing([a, b], [c, d]) {
  const [first, second] = [minus(b, a), minus(d, c)];
  const turn = cross(first, second);
  if (Math.abs(turn) < 1e-12) return null;
  const share = cross(minus(c, a), second) / turn;
  const other = cross(minus(c, a), first) / turn;
  return share >= -1e-9 && share <= 1 + 1e-9 && other >= -1e-9 && other <= 1 + 1e-9 ? share : null;
}

/** Where a straight line meets the edges of a shape, as distances from its beginning. */
export function meets(line, shape) {
  const length = distance(...line);
  const found = edgesOf(shape).map((side) => crossing(line, side)).filter((share) => share !== null).map((share) => share * length).sort((a, b) => a - b);
  return found.filter((value, index) => index === 0 || value - found[index - 1] > 1e-6);
}

/** The stretches of a straight line that lie in an area. */
export function stretches(line, shape) {
  const length = distance(...line);
  const stops = [0, ...meets(line, shape), length];
  return stops.slice(1).map((to, index) => [stops[index], to]).filter(([from, to]) => to - from > 1e-6 && isInside(along(...line, (from + to) / 2 / length), shape));
}

/**
 * How thick an area is, measured square between opposite edges, the longest run first.
 * `mm` is the middle of the run; a tapered layer has `from` and `to` as well. Its place lies in the middle of the run.
 */
export function thicknessesOf(shape) {
  const edges = edgesOf(shape).filter(([a, b]) => distance(a, b) > 1e-6);
  const runs = [];
  edges.forEach((first, index) => edges.slice(index + 1).forEach((second) => {
    const way = unit(minus(first[1], first[0]));
    const back = unit(minus(second[1], second[0]));
    if (Math.abs(dot(way, back)) < NEARLY_PARALLEL) return;
    const place = (point) => dot(minus(point, first[0]), way);
    const [low, high] = [Math.max(0, Math.min(...second.map(place))), Math.min(distance(...first), Math.max(...second.map(place)))];
    if (high - low < 1e-6) return;
    const other = (spot) => { const [a, b] = second.map(place); return along(...second, (spot - a) / (b - a)); };
    const own = (spot) => [first[0][0] + way[0] * spot, first[0][1] + way[1] * spot];
    const middle = (low + high) / 2;
    const [from, mm, to] = [low, middle, high].map((spot) => Math.abs(cross(way, minus(other(spot), first[0]))));
    const at = along(own(middle), other(middle), 0.5);
    if (mm < 1e-3 || !isInside(at, shape) || meets([own(middle), other(middle)], shape).length > 2) return;
    runs.push({ mm, from, to, run: high - low, at, level: Math.abs(way[0]) >= Math.abs(way[1]) });
  }));
  const joined = [];
  for (const one of runs.sort((a, b) => b.run - a.run || a.mm - b.mm)) {
    const same = joined.find((other) => other.level === one.level && Math.abs(other.mm - one.mm) < 0.5);
    if (same) same.run += one.run; else joined.push(one);
  }
  const layers = joined.filter(({ mm, run }) => run >= mm * 0.999);
  return (layers.length ? layers : joined).sort((a, b) => b.run - a.run || a.mm - b.mm).map(({ mm, from, to, run, at, level }) => ({ mm: round(mm), ...(Math.abs(from - to) > 1 ? { from: round(Math.min(from, to)), to: round(Math.max(from, to)) } : {}), run: round(run), at: roundPoint(at), level }));
}

/** How two shapes meet: the smallest gap in mm, where it is, and along what length they touch. */
export function jointOf(first, second, touching = 0.5) {
  let best = { gap: Infinity, at: null };
  let contact = 0;
  for (const one of edgesOf(first)) for (const other of edgesOf(second)) {
    const pairs = [...one.map((point) => [point, nearestOn(other, point)]), ...other.map((point) => [nearestOn(one, point), point])];
    for (const [a, b] of pairs) if (distance(a, b) < best.gap) best = { gap: distance(a, b), at: along(a, b, 0.5) };
    const share = crossing(one, other);
    if (share !== null && best.gap > 0) best = { gap: 0, at: along(...one, share) };
    const way = unit(minus(one[1], one[0]));
    if (Math.abs(dot(way, unit(minus(other[1], other[0])))) < 0.9999 || Math.abs(cross(way, minus(other[0], one[0]))) > touching || Math.abs(cross(way, minus(other[1], one[0]))) > touching) continue;
    const spots = other.map((point) => dot(minus(point, one[0]), way));
    contact += Math.max(0, Math.min(distance(...one), Math.max(...spots)) - Math.max(0, Math.min(...spots)));
  }
  return { gap: round(best.gap), at: best.at && roundPoint(best.at), contact: round(contact) };
}

export default async function () {
  const bent = { corners: [[0, 0], [1000, 0], [1000, 500], [900, 500], [900, 200], [0, 200]] };
  return { area: areaOf(bent), thicknesses: thicknessesOf(bent), joint: jointOf(bent, { corners: [[0, 200], [800, 200], [800, 260], [0, 260]] }), arc: bentSide([0, 0], [10, 0], Math.PI).length };
}
$f_92d74561$, 'UTF8'), 9606, '92d74561be2be47ef7e711ce390a7a986167303d32f0c531ae98e39b9db6d4e8', true),
  ('scripts/notes.js', convert_to($f_b44f2cf5$import { boxOf, distance, pointsOf, round } from "/workspace/skills/detail-review/scripts/geometry.js";
import { changedDxf } from "/workspace/skills/detail-review/scripts/dxf.js";
import { shareOf } from "/workspace/skills/detail-review/scripts/pdf.js";
import { inMetres, sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { sampleDxf, samplePdf } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const TOPICS = ["fire", "physics", "sealing", "drainage", "structure", "drawing"];
const ROW = 46;
const MOST_NOTES = 40;

const middle = (values, otherwise) => (values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : otherwise);
const worded = ({ text, source }) => (source ? `${text} (${source})` : text);
const same = (a, b) => a.replace(/^\d+[.)]?\s+/, "").replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

function wrapped(text) {
  const rows = [""];
  for (const word of text.split(/\s+/)) if (rows.at(-1) && rows.at(-1).length + word.length + 1 > ROW) rows.push(word); else rows[rows.length - 1] += `${rows.at(-1) ? " " : ""}${word}`;
  return rows;
}

/**
 * The notes in the order one reads the drawing, numbered, with a free place for each number.
 * notes   [{ at: [x, y] in mm, topic, text, source, question }]; `source` is where the reason stands, or what in the drawing
 *         was measured. What has no source, or is not sure, is a question: `question: true`.
 * A note whose words already stand in the drawing is left out and named in `already`.
 */
export function numbered(detail, notes) {
  if (notes.length > MOST_NOTES) throw new Error(`${notes.length} notes are too many to read in one detail. Place the ${MOST_NOTES} that matter most.`);
  for (const { text, at, topic, source, question } of notes) {
    if (!text?.trim() || !Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error("Every note needs text and at: [x, y] in mm.");
    if (!TOPICS.includes(topic)) throw new Error(`"${text}": topic is one of ${TOPICS.join(", ")}.`);
    if (!source?.trim() && !question) throw new Error(`"${text}" names no source. Look the reason up and name it, or ask it with question: true.`);
  }
  const there = detail.notes.map(({ text }) => text.replaceAll("\n", " "));
  const already = notes.filter((note) => there.some((text) => same(text, worded(note))));
  const size = middle(detail.notes.map((note) => note.size), 0.02 * Math.max(detail.box[2] - detail.box[0], detail.box[3] - detail.box[1]));
  const radius = 1.3 * size;
  const last = Math.max(0, ...detail.notes.filter(({ text }) => /^\d{1,2}$/.test(text)).map(({ text }) => Number(text)));
  const taken = [];
  const placed = notes.filter((note) => !already.includes(note)).sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]).map((note, index) => {
    let spot = note.at;
    for (let step = 1; taken.some((other) => distance(other, spot) < 2.3 * radius); step += 1) spot = [note.at[0] + 0.45 * radius * step * Math.cos(step * 0.9), note.at[1] + 0.45 * radius * step * Math.sin(step * 0.9)];
    taken.push(spot);
    return { ...note, number: last + index + 1, spot };
  });
  return { placed, already: already.map(({ text }) => text), size, radius };
}

/** Circles, numbers and the list beside the drawing, in millimetres. */
function marks(detail, notes) {
  const { placed, already, size, radius } = numbered(detail, notes);
  const all = boxOf([...detail.parts, ...detail.lines, ...detail.leaders].flatMap(pointsOf).concat(detail.notes.flatMap(({ box }) => box)));
  const x = all[2] + 0.06 * (all[2] - all[0]);
  let y = all[3] - size;
  const shapes = placed.flatMap((note) => {
    const rows = wrapped(`${note.number}  ${worded(note)}`);
    const list = { rows, at: [x, y], number: note.number };
    y -= rows.length * 1.5 * size + 1.2 * size;
    const away = distance(note.spot, note.at);
    const line = away > radius ? { points: [note.spot.map((value, axis) => value + ((note.at[axis] - value) * radius) / away), note.at] } : null;
    return [{ circle: { at: note.spot, radius } }, { number: note.number, at: note.spot }, ...(line ? [line] : []), { list }];
  });
  return { shapes, placed, already, size };
}

/**
 * The change for cad-change that sets the notes into the detail window: a numbered circle at each place, the words beside the drawing.
 * note    one sentence in the person's language, shown on the card
 */
export function notesInArchicad(detail, notes, { note }) {
  if (!detail.window) throw new Error("This detail was read from a file, not from the open model.");
  const { shapes, placed, already, size } = marks(detail, notes);
  const { guid, scale } = detail.window;
  const height = round(size / scale, 2);
  const layer = middle(detail.notes.map(({ raw }) => raw?.layerIndex).filter(Number.isInteger), undefined);
  const own = layer === undefined ? {} : { layerIndex: layer };
  const text = (words, at, anchor) => ({ ...own, text: words, coordinate: { ...inMetres(at), z: 0 }, height, style: { anchor } });
  const step = (command, list, items) => (items.length ? [{ command, params: { databaseId: { guid }, [list]: items }, note }] : []);
  return {
    change: placed.length ? { steps: [
      ...step("elements_create_circles", "circlesData", shapes.filter(({ circle }) => circle).map(({ circle }) => ({ ...own, origin: inMetres(circle.at), radius: round(circle.radius / 1000, 4) }))),
      ...step("elements_create_line_elements", "linesData", shapes.filter(({ points }) => points).map(({ points: [a, b] }) => ({ ...own, begCoordinate: inMetres(a), endCoordinate: inMetres(b) }))),
      ...step("elements_create_texts", "textsData", [...shapes.filter(({ number }) => number).map(({ number, at }) => text(String(number), at, "MiddleMiddle")), ...shapes.filter(({ list }) => list).map(({ list }) => text(list.rows.join("\n"), list.at, "LeftTop"))]),
    ] } : {},
    placed: placed.map(({ number, text: words }) => ({ number, text: words })), already,
  };
}

/** The own DXF with the notes on a layer of their own, as bytes for a new file. */
export function notesInDxf(bytes, detail, notes, { layer }) {
  const { shapes, placed, already, size } = marks(detail, notes);
  const drawn = shapes.flatMap((one) => (one.list ? one.list.rows.map((text, index) => ({ text, at: [one.list.at[0], one.list.at[1] - index * 1.5 * size], size })) : one.number ? [{ text: String(one.number), at: one.at, size, centred: true }] : [one]));
  return { bytes: changedDxf(bytes, detail.millimetres, { add: { layer, shapes: drawn } }), placed: placed.map(({ number, text }) => ({ number, text })), already };
}

/** The items for annotation-batch-create on a PDF. A measured shortfall is a finding the person can set aside; what is not sure is a question. */
export function notesOnPage(detail, notes) {
  if (!detail.page) throw new Error("Annotations go on a PDF page. This detail was not read from one.");
  const { placed, already } = numbered(detail, notes);
  return { items: placed.map(({ at, text, source, question, subject }) => ({ page: detail.page.number, shape: "point", ...shareOf(detail.page, at), kind: question ? "question" : "defect", finding: question ? "undecidable" : "deviation", body: text, ...(source ? { basis: source } : {}), ...(subject ? { subject } : {}) })), already };
}

export default async function () {
  const notes = [
    { at: [1790, 580], topic: "sealing", text: "Check the upstand: 12 cm above the gravel are drawn, 15 cm are asked for.", source: "Sample source" },
    { at: [1800, 650], topic: "physics", text: "The parapet has no insulation on its inner side. Is that meant?", question: true },
  ];
  const detail = await readDetail({ file: sampleDxf() });
  const marked = await readDetail({ file: notesInDxf(sampleDxf(), detail, notes, { layer: "Notes" }).bytes });
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  return { twice: notesInDxf(sampleDxf(), marked, notes, { layer: "Notes" }).already.length, circles: marked.lines.filter(({ closed }) => closed).length, items: notesOnPage(await readDetail({ file: await samplePdf() }), notes).items, commands: notesInArchicad(model, notes, { note: "Sets two notes." }).change.steps.map(({ command }) => command) };
}
$f_b44f2cf5$, 'UTF8'), 8385, 'b44f2cf5b824a5f08a15fbb9c28ff0c71d0a7eb5bc4a04f4826dd6fdb9b1de64', true),
  ('scripts/pdf.js', convert_to($f_56547d44$import { readFile } from "node:fs/promises";
import { getDocumentProxy, getResolvedPDFJS } from "unpdf";
import { boxOf, distance } from "/workspace/skills/detail-review/scripts/geometry.js";
import { areasFrom } from "/workspace/skills/detail-review/scripts/dxf.js";
import { samplePdf } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const MILLIMETRES_PER_POINT = 25.4 / 72;
const CURVE_STEPS = 8;
const SMALLEST = 0.5;
const WITHOUT_MARKUP = { annotationMode: 0 };
const hex = (args) => (typeof args[0] === "string" ? args[0] : `#${[...args].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`);

const times = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const placed = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function pathsOf(data, matrix) {
  const paths = [];
  let points = [];
  const finish = (closed) => { if (points.length > 1) paths.push({ points, closed }); points = []; };
  for (let at = 0; at < data.length;) {
    const kind = data[at];
    const spot = (from) => placed(matrix, [data[from], data[from + 1]]);
    if (kind === 0) { finish(false); points = [spot(at + 1)]; at += 3; }
    else if (kind === 1) { points.push(spot(at + 1)); at += 3; }
    else if (kind === 2 || kind === 3) {
      const [a, count] = [points.at(-1) ?? spot(at + 1), kind === 2 ? 3 : 2];
      const controls = [a, ...Array.from({ length: count }, (_, index) => spot(at + 1 + index * 2))];
      for (let step = 1; step <= CURVE_STEPS; step += 1) {
        let level = controls;
        while (level.length > 1) level = level.slice(1).map((point, index) => point.map((value, axis) => level[index][axis] + ((value - level[index][axis]) * step) / CURVE_STEPS));
        points.push(level[0]);
      }
      at += 1 + count * 2;
    } else { const start = points[0]; finish(true); points = start ? [start] : []; at += 1; }
  }
  finish(false);
  return paths;
}

const withoutRepeats = (points) => points.filter((point, index) => index === 0 || distance(point, points[index - 1]) > 1e-3);
const ringOf = ({ points }) => { const own = withoutRepeats(points); return own.length > 1 && distance(own[0], own.at(-1)) < 1e-3 ? own.slice(0, -1) : own; };

/** What is drawn on a page, in points from its lower left corner as a person sees it: areas from fills and from the outlines that clip a hatch, and lines. */
async function paintedOn(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList(WITHOUT_MARKUP);
  const view = page.getViewport({ scale: 1 });
  const upright = times([1, 0, 0, -1, 0, view.height], view.transform);
  const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  let state = { matrix: upright, fill: "#000000", stroke: "#000000" };
  const kept = [];
  const shapes = [];
  let clips = false;
  const whole = view.width * view.height;
  const add = (rings, fill) => {
    for (const area of areasFrom(rings)) {
      const [left, low, right, high] = boxOf(area.corners);
      if (right - left < SMALLEST && high - low < SMALLEST) continue;
      if ((right - left) * (high - low) > 0.8 * whole) continue;
      const same = shapes.find((one) => one.corners && boxOf(one.corners).every((value, index) => Math.abs(value - [left, low, right, high][index]) < 0.3) && one.corners.length === area.corners.length);
      if (same) { if (fill !== "hatch") same.fill = fill; } else shapes.push({ ...area, fill });
    }
  };
  fnArray.forEach((operation, index) => {
    const args = argsArray[index];
    if (operation === OPS.save) kept.push(state);
    else if (operation === OPS.restore) state = kept.pop() ?? state;
    else if (operation === OPS.transform) state = { ...state, matrix: times(state.matrix, args) };
    else if (operation === OPS.paintFormXObjectBegin) { kept.push(state); if (args[0]) state = { ...state, matrix: times(state.matrix, args[0]) }; }
    else if (operation === OPS.paintFormXObjectEnd) state = kept.pop() ?? state;
    else if (operation === OPS.setFillRGBColor) state = { ...state, fill: hex(args) };
    else if (operation === OPS.setStrokeRGBColor) state = { ...state, stroke: hex(args) };
    else if (operation === OPS.setFillColorN) state = { ...state, fill: "hatch" };
    else if (operation === OPS.clip || operation === OPS.eoClip) clips = true;
    else if (operation === OPS.constructPath) {
      const [paint, [data]] = args;
      const paths = data ? pathsOf(data, state.matrix) : [];
      const rings = paths.map(ringOf).filter((ring) => ring.length > 2);
      if (fills.has(paint) && rings.length) add(rings, state.fill);
      else if (clips && paint === OPS.endPath && rings.length) add(rings, "hatch");
      if (strokes.has(paint)) for (const { points, closed } of paths) shapes.push({ points: withoutRepeats(closed ? [...points, points[0]] : points), ...(closed ? { closed } : {}), colour: state.stroke });
      clips = false;
    }
  });
  return { shapes: shapes.filter((one) => one.corners || one.points.length > 1), width: view.width, height: view.height, upright };
}

function linesOfText(items, upright) {
  const words = items.filter(({ str }) => str?.trim()).map(({ str, transform, width, height }) => {
    const matrix = times(upright, transform);
    const size = Math.hypot(matrix[2], matrix[3]) || height;
    return { text: str, at: [matrix[4], matrix[5]], size, turned: Math.round((Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI), width };
  });
  const lines = [];
  for (const word of words) {
    const before = lines.findLast((one) => one.turned === word.turned && Math.abs(one.size - word.size) < 0.2 * word.size && [word].some(({ at }) => {
      const angle = (one.turned * Math.PI) / 180;
      const [x, y] = [at[0] - one.at[0], at[1] - one.at[1]];
      const [ahead, up] = [x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)];
      return Math.abs(up) < 0.3 * word.size && ahead > 0 && ahead - one.width < 0.9 * word.size;
    }));
    if (!before) { lines.push({ ...word }); continue; }
    const reach = distance(before.at, word.at);
    before.text += `${reach - before.width > 0.12 * word.size && !/\s$/.test(before.text) ? " " : ""}${word.text}`;
    before.width = reach + word.width;
  }
  return lines.map((one) => ({ ...one, text: one.text.replace(/\s+/g, " ").trim() }));
}

export async function openPdf(path) {
  return getDocumentProxy(new Uint8Array(typeof path === "string" ? await readFile(path) : path), { verbosity: 0 });
}

const scalesIn = (texts) => [...new Set(texts.flatMap(({ text }) => [...text.matchAll(/(?<![\d.,:])1\s*:\s*(\d{1,4}(?:[.,]5)?)(?![\d:%])/g)].map(([, value]) => Number(value.replace(",", ".")))).filter((value) => value >= 1 && value <= 1000))];

/**
 * The areas, lines and texts of one page in millimetres of the building, counted from the lower left corner of the page.
 * `scale` is 10 for a drawing at 1:10; left out, it is taken from the page if the page names exactly one.
 */
export async function shapesOfPdf(source, { page = 1, scale } = {}) {
  const document = await openPdf(source);
  if (page < 1 || page > document.numPages) throw new Error(`There is no page ${page}. The file has ${document.numPages}.`);
  const { OPS } = await getResolvedPDFJS();
  const sheet = await document.getPage(page);
  const { shapes, width, height, upright } = await paintedOn(sheet, OPS);
  const texts = linesOfText((await sheet.getTextContent()).items, upright);
  if (!shapes.length) throw new Error(`Page ${page} holds no drawn lines, only a picture or nothing. A scan cannot be measured here: ask for the PDF as it was plotted, or for the DXF.`);
  const stated = scalesIn(texts);
  const chosen = scale ?? (stated.length === 1 ? stated[0] : null);
  if (!chosen) throw new Error(stated.length ? `Page ${page} names several scales: ${stated.map((one) => `1:${one}`).join(", ")}. Say which one the detail has, as scale.` : `Page ${page} names no scale. Ask for it, and give it as scale (10 for 1:10).`);
  const factor = MILLIMETRES_PER_POINT * (sheet.userUnit ?? 1) * chosen;
  const large = ([x, y]) => [x * factor, y * factor];
  return {
    shapes: [
      ...shapes.map((one, index) => ({ ...one, id: `page${page}-${index}`, layer: "", ...(one.corners ? { corners: one.corners.map(large), holes: one.holes.map((ring) => ring.map(large)) } : { points: one.points.map(large) }) })),
      ...texts.map(({ text, at, size, turned, width: wide }, index) => ({ id: `page${page}-text${index}`, layer: "", text, at: large(at), size: size * factor, turned, wide: wide * factor, anchor: [0, 0] })),
    ],
    unread: {}, skipped: 0, millimetres: factor, unitFrom: scale ? "given" : "page",
    page: { number: page, scale: chosen, width: width * factor, height: height * factor, factor, upright },
  };
}

/** A place in the detail as the share of the page that annotations count in, from its upper left corner. */
export const shareOf = ({ width, height }, [x, y]) => ({ x: Math.max(0, Math.min(1, x / width)), y: Math.max(0, Math.min(1, 1 - y / height)) });

export default async function () {
  const { shapes, page } = await shapesOfPdf(await samplePdf());
  return { areas: shapes.filter(({ corners }) => corners).length, texts: shapes.filter(({ text }) => text).map(({ text }) => text), scale: page.scale };
}
$f_56547d44$, 'UTF8'), 9635, '56547d442878827604706e870fb5994472d15fe15472785b4bcb63855d47b1f4', true),
  ('scripts/sample-detail.js', convert_to($f_747be0f6$import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const box = (left, low, right, high) => [[left, low], [right, low], [right, high], [left, high]];

/** An invented parapet at 1:10, in millimetres: gravel, membrane, insulation, concrete, facade insulation, sheet metal. */
export const sampleShapes = () => ({
  areas: [
    { layer: "Concrete", fill: "ANSI31", corners: [[0, 0], [1800, 0], [1800, -300], [2000, -300], [2000, 800], [1800, 800], [1800, 220], [0, 220]] },
    { layer: "Insulation", fill: "INSUL", corners: box(0, 220, 1800, 400) },
    { layer: "Membrane", fill: "SOLID", corners: [[0, 400], [1800, 400], [1800, 580], [1790, 580], [1790, 410], [0, 410]] },
    { layer: "Gravel", fill: "GRAVEL", corners: box(0, 410, 1790, 460) },
    { layer: "Insulation", fill: "INSUL", corners: box(2000, -300, 2160, 800) },
    { layer: "Metal", fill: "SOLID", corners: box(1780, 800, 2200, 802) },
  ],
  labels: [
    { text: "Kies 5 cm", at: [300, 1000], tip: [300, 435] },
    { text: "Abdichtung 2-lagig", at: [550, 1070], tip: [600, 405] },
    { text: "Dämmung 18 cm", at: [900, 1000], tip: [900, 310] },
    { text: "Stahlbeton 22 cm", at: [1200, 1070], tip: [1200, 110] },
    { text: "WDVS 16 cm", at: [2300, 500], tip: [2080, 480] },
    { text: "Blech 2 mm", at: [2300, 900], tip: [2150, 801] },
  ],
  title: { text: "D-04 Attika M 1:10", at: [0, -500] },
});

/** The sample as an ASCII DXF. `scale` turns millimetres into the unit of the file, `units` is its $INSUNITS. */
export function sampleDxf({ units = 4, scale = 1, shapes = sampleShapes(), dimensions = [{ from: [100, 220], to: [100, 400] }] } = {}) {
  let handle = 0x100;
  const next = () => { handle += 1; return handle.toString(16).toUpperCase(); };
  const at = (code, [x, y]) => [[code, x * scale], [code + 10, y * scale], [code + 20, 0]];
  const flat = (code, [x, y]) => [[code, x * scale], [code + 10, y * scale]];
  const head = (type, layer, kind) => [[0, type], [5, next()], [330, "1F"], [100, "AcDbEntity"], [8, layer], [100, kind]];
  const hatch = ({ layer, fill, corners, holes = [] }) => [...head("HATCH", layer, "AcDbHatch"), [10, 0], [20, 0], [30, 0], [2, fill], [70, fill === "SOLID" ? 1 : 0], [71, 0], [91, 1 + holes.length],
    ...[corners, ...holes].flatMap((ring) => [[92, 3], [72, 0], [73, 1], [93, ring.length], ...ring.flatMap((corner) => flat(10, corner)), [97, 0]]), [75, 0], [76, 1], [98, 0]];
  const text = ({ text: words, at: place, layer = "Text" }) => [...head("TEXT", layer, "AcDbText"), ...at(10, place), [40, 35 * scale], [1, words], [100, "AcDbText"]];
  const line = (layer, from, to) => [...head("LINE", layer, "AcDbLine"), ...at(10, from), ...at(11, to)];
  const dimension = ({ from, to, written = "<>" }) => [...head("DIMENSION", "Dimension", "AcDbDimension"), ...at(10, [from[0] - 50, from[1]]), ...at(11, [from[0] - 80, (from[1] + to[1]) / 2]), [70, 32], [1, written], [100, "AcDbAlignedDimension"], ...at(13, from), ...at(14, to), [50, 90], [100, "AcDbRotatedDimension"]];
  const layers = [...new Set([...shapes.areas.map(({ layer }) => layer), "Text", "Dimension"])];
  const body = [
    ...shapes.areas.flatMap(hatch),
    ...shapes.labels.flatMap((label) => [...text(label), ...(label.tip ? line("Text", [label.at[0], label.at[1] - 20], label.tip) : [])]),
    ...(shapes.title ? text(shapes.title) : []), ...dimensions.flatMap(dimension),
  ];
  const tags = [
    [0, "SECTION"], [2, "HEADER"], [9, "$ACADVER"], [1, "AC1021"], ...(units === null ? [] : [[9, "$INSUNITS"], [70, units]]), [9, "$HANDSEED"], [5, "FFFF"], [0, "ENDSEC"],
    [0, "SECTION"], [2, "TABLES"], [0, "TABLE"], [2, "LAYER"], [5, "2"], [330, "0"], [100, "AcDbSymbolTable"], [70, layers.length],
    ...layers.flatMap((name) => [[0, "LAYER"], [5, next()], [330, "2"], [100, "AcDbSymbolTableRecord"], [100, "AcDbLayerTableRecord"], [2, name], [70, 0], [62, 7], [6, "CONTINUOUS"]]), [0, "ENDTAB"], [0, "ENDSEC"],
    [0, "SECTION"], [2, "ENTITIES"], ...body, [0, "ENDSEC"], [0, "EOF"],
  ];
  return new TextEncoder().encode(`${tags.map(([code, content]) => `${String(code).padStart(3)}\n${content}`).join("\n")}\n`);
}

const COLOURS = { Concrete: rgb(0.7, 0.7, 0.7), Insulation: rgb(1, 0.9, 0.5), Membrane: rgb(0, 0, 0), Gravel: rgb(0.85, 0.8, 0.7), Metal: rgb(0.2, 0.3, 0.6) };

/** The sample plotted at 1:10 on one page. `edit` gets the pdf-lib document and page, and the function from millimetres to points. */
export async function samplePdf({ shapes = sampleShapes(), edit } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([842, 595]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const point = ([x, y]) => [(x + 200) / 10 / (25.4 / 72), (y + 700) / 10 / (25.4 / 72)];
  for (const { layer, corners } of shapes.areas) {
    const outline = corners.map(point);
    page.drawSvgPath(`${outline.map(([x, y], index) => `${index ? "L" : "M"} ${x} ${-y}`).join(" ")} Z`, { x: 0, y: 0, color: COLOURS[layer] ?? rgb(0.5, 0.5, 0.5) });
  }
  for (const { text, at, tip } of [...shapes.labels, ...(shapes.title ? [shapes.title] : [])]) {
    const [x, y] = point(at);
    page.drawText(text, { x, y, size: 9, font });
    if (tip) { const [begin, end] = [point([at[0], at[1] - 20]), point(tip)]; page.drawLine({ start: { x: begin[0], y: begin[1] }, end: { x: end[0], y: end[1] }, thickness: 0.4 }); }
  }
  await edit?.({ pdf, page, point });
  return pdf.save();
}

export default async function () {
  await mkdir("/workspace/out", { recursive: true });
  await writeFile("/workspace/out/parapet.dxf", sampleDxf());
  await writeFile("/workspace/out/parapet.pdf", await samplePdf());
  return ["parapet.dxf", "parapet.pdf"];
}
$f_747be0f6$, 'UTF8'), 5738, '747be0f6e1519f2fea51729c32613eaa9b700ade6eff00acad29a283f5a374a9', true),
  ('scripts/variant.js', convert_to($f_9d2c5540$import { boxOf, distance, dot, edgesOf, isInside, jointOf, minus, movedShape, round, thicknessesOf, toShape, unit } from "/workspace/skills/detail-review/scripts/geometry.js";
import { changedDxf } from "/workspace/skills/detail-review/scripts/dxf.js";
import { inMetres, named, sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";
import { partOf, readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { sampleDxf } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const MOVED = 1e-6;
const SETTINGS = {
  Hatch: ["layerIndex", "contourPenIndex", "contourPenWeight", "contourLineTypeId", "fillPenIndex", "fillBackgroundPenIndex", "buildingMaterialId", "fillId", "fillCategory", "fillOrientation", "arcs"],
  Line: ["layerIndex", "linePenIndex", "lineTypeId", "lineCategory", "startArrow", "endArrow"],
  PolyLine: ["layerIndex", "linePenIndex", "lineTypeId", "lineCategory", "drawSegmentMode", "startArrow", "endArrow", "arcs"],
  Circle: ["layerIndex", "linePenIndex", "lineTypeId", "lineCategory", "radius"],
  Text: ["layerIndex", "justification", "style"],
  Label: ["layerIndex", "labelClass", "style", "leaderLine", "textWay"],
};
const READ_ONLY = { style: ["lineCount", "boxWidth", "boxHeight", "nonBreaking"], leaderLine: ["begCoordinate", "midCoordinate", "endCoordinate"] };

export const mapShape = (shape, move) => { const own = movedShape(shape, move); return own.corners ? { ...own, thicknesses: thicknessesOf(own) } : own; };

function overlaps(first, second) {
  const deep = (point, shape) => isInside(point, shape) && Math.min(...edgesOf(shape).map((side) => toShape(point, { points: side }))) > 1;
  const probes = (shape) => edgesOf(shape).flatMap(([a, b]) => [0, 0.25, 0.5, 0.75].map((share) => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]));
  return probes(first).some((point) => deep(point, second)) || probes(second).some((point) => deep(point, first));
}

/** What no longer fits once parts have moved: joints that open, and parts that run into each other. */
export function misfits(before, after) {
  const [opens, over] = [[], []];
  after.parts.forEach((first, index) => after.parts.slice(index + 1).forEach((second, offset) => {
    const [a, b] = [before.parts[index], before.parts[index + 1 + offset]];
    if (first === a && second === b) return;
    const [was, is] = [jointOf(a, b), jointOf(first, second)];
    if (was.gap <= 0.5 && is.gap > 0.5) opens.push({ parts: [a.key, b.key], gap: is.gap, at: is.at });
    if (overlaps(first, second) && !overlaps(a, b)) over.push([a.key, b.key]);
  }));
  return { opens, overlaps: over };
}

/**
 * The detail with everything beyond a line pushed by `by` millimetres, as one stretches a drawing: what the line runs through
 * grows or shrinks, what lies beyond it moves along.
 * through     a point on that line, such as the place of a thickness
 * direction   [0, 1] pushes upwards, [1, 0] to the right
 * parts       only these keys take part; left out, everything does
 * within      [left, low, right, high]: only corners in this frame
 * Read `opens`, `overlaps` and `turned` before showing it: they say what no longer fits.
 */
export function stretched(detail, { through, direction, by, parts, within }) {
  const way = unit(direction);
  if (!by || !dot(way, way)) throw new Error("Say by how many mm, and in which direction.");
  const chosen = parts && new Set(parts.map((key) => partOf(detail, key).id));
  const beyond = (point) => dot(minus(point, through), way) > MOVED && (!within || (point[0] >= within[0] && point[0] <= within[2] && point[1] >= within[1] && point[1] <= within[3]));
  const push = (point) => (beyond(point) ? [point[0] + way[0] * by, point[1] + way[1] * by] : point);
  const touched = (shape) => [shape.corners ?? [], ...(shape.holes ?? []), shape.points ?? [], [shape.at, shape.tip, shape.from, shape.to].filter(Boolean)].flat();
  const moves = new Map();
  const changed = [];
  const turned = [];
  const apply = (shape, own = push) => {
    const points = touched(shape);
    const count = points.filter((point) => distance(own(point), point) > MOVED).length;
    if (!count) return shape;
    if (shape.locked) throw new Error(`${shape.key ?? shape.id} stands in a block and cannot be changed alone. Ask for the drawing with its blocks exploded.`);
    if (shape.round && count < points.length) throw new Error(`The line runs through a curve (${shape.key ?? shape.id}). Choose another place for it.`);
    const after = mapShape(shape, own);
    for (const id of shape.ids ?? [shape.id]) moves.set(id.replace(/#\d+$/, ""), own);
    if (shape.corners) {
      changed.push({ key: shape.key, did: count < points.length ? "stretched" : "moved", before: shape.thicknesses[0]?.mm ?? null, after: after.thicknesses[0]?.mm ?? null });
      const bent = edgesOf(shape).filter(([a, b], index) => { const [c, d] = edgesOf(after)[index]; const [p, q] = [unit(minus(b, a)), unit(minus(d, c))]; return Math.abs(p[0] * q[1] - p[1] * q[0]) > 0.002; }).length;
      if (bent) turned.push({ key: shape.key, edges: bent });
    }
    return after;
  };
  const takesPart = (shape) => !chosen || chosen.has(shape.id);
  const next = { ...detail, parts: detail.parts.map((one) => (takesPart(one) ? apply(one) : one)), lines: detail.lines.map((one) => (takesPart(one) ? apply(one) : one)) };
  const moving = new Set(changed.map(({ key }) => key));
  const follows = (note) => !chosen || (note.parts ?? []).some(({ key }) => moving.has(key));
  next.notes = detail.notes.map((note) => {
    if (!note.tip || !follows(note) || !beyond(note.tip)) return note;
    if (note.type === "Label") moves.set(note.id, (point) => (distance(point, note.tip) < 1 ? push(point) : point));
    return { ...note, tip: push(note.tip) };
  });
  const tips = new Map(detail.notes.filter((note) => note.tip && follows(note)).map((note) => [note.tip.join(), push(note.tip)]));
  next.leaders = detail.leaders.map((line) => { const end = line.points.find((point) => tips.has(point.map((value) => round(value)).join())); return end ? apply(line, (point) => (point === end || distance(point, end) < 0.01 ? push(point) : point)) : line; });
  next.dimensions = detail.dimensions.map((one) => (chosen ? one : apply(one)));
  next.box = boxOf(next.parts.flatMap(({ corners }) => corners));
  const labelled = [];
  for (const { key, before, after } of changed) if (before !== after) for (const { text, named, note } of partOf(detail, key).labels ?? []) if (named) labelled.push({ part: key, note, text, drawnNow: after });
  return { detail: next, moves, changed, turned, ...misfits(detail, next), labelsToChange: labelled, dimensionsMoved: next.dimensions.filter((one, index) => one !== detail.dimensions[index]).map(({ id }) => id) };
}

/** The own DXF with the variant in it, as bytes for a new file; `texts` maps the id of a note to its new words. Everything else stays as it was drawn. */
export const variantDxf = (bytes, detail, { moves }, texts = {}) => changedDxf(bytes, detail.millimetres, { moves, texts: new Map(Object.entries(texts)) });

export const picked = (raw, type) => Object.fromEntries((SETTINGS[type] ?? []).filter((key) => raw[key] !== undefined && !(key.endsWith("Id") && !named(raw[key])) && !(key === "fillId" && named(raw.buildingMaterialId))).map((key) => [key, READ_ONLY[key] ? Object.fromEntries(Object.entries(raw[key]).filter(([name]) => !READ_ONLY[key].includes(name))) : raw[key]]));
const metric = ({ x, y }) => [x * 1000, y * 1000];

/** The settings and places of one element drawn in Archicad, with every place sent through `move`. */
export function redrawn({ type, raw }, move) {
  const at = (place) => inMetres(move(metric(place)));
  const own = picked(raw, type);
  if (type === "Hatch") return ["elements_create_hatches", "hatchesData", { ...own, coordinates: raw.coordinates.map(at), ...(raw.holes?.length ? { holes: raw.holes.map((hole) => ({ polygonOutline: (hole.polygonOutline ?? hole.polygonCoordinates).map(at), ...(hole.polygonArcs ? { polygonArcs: hole.polygonArcs } : {}) })) } : {}) }];
  if (type === "Line") return ["elements_create_line_elements", "linesData", { ...own, begCoordinate: at(raw.begCoordinate), endCoordinate: at(raw.endCoordinate) }];
  if (type === "PolyLine") return ["elements_create_polylines", "polylinesData", { ...own, coordinates: raw.coordinates.map(at) }];
  if (type === "Circle") return ["elements_create_circles", "circlesData", { ...own, origin: at(raw.origin) }];
  if (type === "Text") return ["elements_create_texts", "textsData", { ...own, text: raw.text, height: raw.height, coordinate: { ...at(raw.position), z: 0 }, ...(raw.width ? { width: raw.width } : {}) }];
  if (type === "Label" && raw.labelClass === "Text") return ["elements_create_labels", "labelsData", { ...own, text: raw.text, begCoordinate: at(raw.begCoordinate), midCoordinate: at(raw.midCoordinate), endCoordinate: at(raw.endCoordinate) }];
  return null;
}

const drawingOf = (detail) => { if (!detail.window) throw new Error("This detail was read from a file, not from the open model."); return { guid: detail.window.guid }; };
const shapesIn = (detail) => [...detail.parts, ...detail.lines, ...detail.leaders, ...detail.notes].filter(({ raw }) => raw);

/**
 * The change for cad-change that draws a variant beside the detail, in the same window, so that the detail stays as it is.
 * note    one sentence in the person's language, shown on the card
 * title   the words over the variant, such as "Variante B: Hochzug 15 cm"
 */
export function variantBeside(detail, { moves }, { note, title, texts = {} }) {
  const databaseId = drawingOf(detail);
  const [left, low, right, high] = boxOf([...shapesIn(detail).flatMap((one) => [...(one.corners ?? []), ...(one.points ?? []), ...(one.box ?? []), ...(one.tip ? [one.tip] : [])])]);
  const aside = right - left + 0.15 * (right - left);
  const steps = new Map();
  const skipped = [];
  const add = (command, list, item) => steps.set(command, { command, params: { databaseId, [list]: [...(steps.get(command)?.params[list] ?? []), item] }, note });
  for (const shape of shapesIn(detail)) {
    const move = moves.get(shape.id) ?? ((point) => point);
    const change = redrawn({ ...shape, raw: texts[shape.id] ? { ...shape.raw, text: texts[shape.id] } : shape.raw }, (point) => { const [x, y] = move(point); return [x + aside, y]; });
    if (change) add(...change); else skipped.push({ type: shape.type, id: shape.id });
  }
  add("elements_create_texts", "textsData", { text: title, coordinate: { ...inMetres([left + aside, high + 0.08 * (high - low)]), z: 0 }, height: 5 });
  return { change: { steps: [...steps.values()] }, left: skipped };
}

/** The change for cad-change that alters the detail itself, element by element. Lines and circles are drawn anew, since Archicad cannot alter them here. */
export function changedInPlace(detail, { moves }, { note, texts = {} }) {
  const databaseId = drawingOf(detail);
  const [hatches, polylines, labels, words, gone] = [[], [], [], [], []];
  const made = new Map();
  for (const shape of shapesIn(detail)) {
    const [move, text] = [moves.get(shape.id), texts[shape.id]];
    if (!move && !text) continue;
    const elementId = { guid: shape.id };
    const moved = move ? redrawn(shape, move) : null;
    if (move && !moved) throw new Error(`Archicad cannot change ${shape.key} (${shape.type}) here. It has to be moved by hand.`);
    const [command, list, item] = moved ?? [];
    if (shape.type === "Hatch") hatches.push({ elementId, coordinates: item.coordinates, ...(item.arcs ? { arcs: item.arcs } : {}), ...(item.holes ? { holes: item.holes } : {}) });
    else if (shape.type === "PolyLine") polylines.push({ elementId, coordinates: item.coordinates, ...(item.arcs ? { arcs: item.arcs } : {}) });
    else if (shape.type === "Label") labels.push({ elementId, ...(text ? { text } : {}), ...(move ? { begCoordinate: item.begCoordinate, midCoordinate: item.midCoordinate, endCoordinate: item.endCoordinate } : {}) });
    else if (shape.type === "Text") words.push({ elementId, ...(text ? { text } : {}), ...(move ? { position: { x: item.coordinate.x, y: item.coordinate.y } } : {}) });
    else { gone.push({ elementId }); made.set(command, { command, params: { databaseId, [list]: [...(made.get(command)?.params[list] ?? []), item] }, note }); }
  }
  const step = (command, list, items, own = true) => (items.length ? [{ command, params: { ...(own ? { databaseId } : {}), [list]: items }, note }] : []);
  return { change: { steps: [
    ...step("elements_modify_hatches", "hatchesWithDetails", hatches), ...step("elements_modify_polylines", "polylinesWithDetails", polylines), ...made.values(),
    ...step("elements_modify_labels", "labelsWithDetails", labels, false), ...step("elements_modify_texts", "textsWithDetails", words, false), ...step("elements_delete_elements", "elements", gone, false),
  ] } };
}

export default async function () {
  const bytes = sampleDxf();
  const detail = await readDetail({ file: bytes });
  const insulation = detail.parts.find(({ labels }) => labels?.some(({ named }) => named?.mm === 180));
  const thicker = stretched(detail, { through: insulation.thicknesses[0].at, direction: [0, 1], by: 20 });
  const again = await readDetail({ file: variantDxf(bytes, detail, thicker) });
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const beside = variantBeside(model, stretched(model, { through: insulation.thicknesses[0].at, direction: [0, 1], by: 20 }), { note: "Draws a variant beside the detail.", title: "Variant B" });
  return { changed: thicker.changed, opens: thicker.opens, overlaps: thicker.overlaps, labelsToChange: thicker.labelsToChange, read: again.parts.find(({ id }) => id === insulation.id).thicknesses[0].mm, commands: beside.change.steps.map(({ command }) => command) };
}
$f_9d2c5540$, 'UTF8'), 13901, '9d2c554024dede456627559cf372ad1dca00d9309a122f446dd23f4eb0fcbac8', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'detail-review'
  AND "platform_skills"."revision" = '5bd89b59f0143a0da43330b77926a30021dce69128972dfdaf746171d14e3107'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'detail-review' AND "created_by" = 'migration' AND "revision" = '5bd89b59f0143a0da43330b77926a30021dce69128972dfdaf746171d14e3107'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

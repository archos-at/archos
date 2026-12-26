-- 0408: the platform skill detail-returns compares a detail that came back
-- with the own one, reads the marks of a PDF, and takes over what the person
-- chooses, into a DXF or a detail window of the open model.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- detail-returns: 5 files, revision c99a138a5bc3dfff878f673325938c976940f604d13d33751dae30a8aa4e5bb4
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'detail-returns',
  $s_f4c82522$A detail came back from a structural engineer, a specialist planner or a contractor, as a PDF with comments and marks or as a changed DXF? Lists each change against the own detail, marks conflicts, and takes over what the person chooses.$s_f4c82522$,
  $s_eeacd0a2$# Take over a return

Somebody sent a detail back with changes. You find every one, say what it does to the own planning, and take over only what the person chooses. Read `detail-review` first: its scripts read the drawings. For the open model read `open-model` too: it says how a change is proposed.

## Compare

```js
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js"
import { readReturn, listed } from "/workspace/skills/detail-returns/scripts/compare.js"
export default async () => {
  const mine = await readDetail({ file: "/workspace/in/own.dxf" }) // or { read, drawing: "D-04" } for the open model
  return listed(await readReturn(mine, { file: "/workspace/in/return.pdf", scale: 10 }))
}
```

- The own detail is the one that counts today. Best is the drawing in the open model or its DXF: a PDF can be compared, but nothing can be drawn into it.
- `changes` are redrawn places, each with a key. `layer` is a thickness, `outline` an edge that moved, `moved` a part that went as a whole, `shape` a new outline, `part` a new or missing part, `text` and `lines` the rest. `goesAlong` are parts that follow; one with `before` and `after` got another thickness too, so name it.
- `marks` are comments and drawn marks of a PDF, with what they say, on which words they lie and which parts are `near`. You read what they ask for. A mark without words, or one that can mean two things, is a question to the person or to whoever set it.
- Look at the page yourself as well. Handwriting and printed marks in a scan are found by nobody but you.
- `laid` says how the two drawings were laid over each other. `orElse` are other ways that nearly fit: if a list looks odd, or the return was moved and several changes have the same size, give two matching places as `match`.
- It is refused when the drawings hardly meet. Then the scale may be wrong, or a shop drawing shows something else: look at both and give `match`, or compare by eye and say so.
- `notFound`, `linesNotCompared` and `textsOutside` are what was not compared. Say it when it matters. Differences below `room` in mm are not listed.
- A DWG cannot be read: ask for a DXF of it. An IFC is a model, not a detail: say so.

## Weigh it

```js
import { takenOver, conflicts } from "/workspace/skills/detail-returns/scripts/takeover.js"
const taken = takenOver(mine, found, { changes: ["C1"], texts: { T2: "Stahlbeton 25 cm" } })
conflicts(mine, taken, { roles, limits, inside, outside }) // the options of `measured` in detail-review
```

- Try each change alone. `conflicts` are findings the own detail did not have. `opens` and `overlaps` are parts that no longer fit each other, `labelsToChange` words that are now wrong.
- Look up what a change touches in the building law and standards you can search and in the office's own rules, with its source. Without a source it is a question.
- `reaches` means that the outer edge of the detail moves. Other drawings show that edge too: look at the elevation, the section or the neighbouring detail, and name the drawing it contradicts.
- A change against a decision that is noted in the project is a conflict too. Say who decided what.

## List and ask

List every change in the chat, numbered as in the drawing: the place, before and after, who asked for it, and the conflict if there is one. Then ask which ones to take over. Offer to ask the sender back where something contradicts the planning, and write that question as a draft; the person sends it.

Nothing is taken over that was not chosen, also not when it looks harmless.

## Take over

```js
import { inArchicad, inDxf } from "/workspace/skills/detail-returns/scripts/takeover.js"
```

- `changes` are the chosen keys. `texts` are new words for an own text, by its key. `add` is `[{ text, tip, at }]` for a new text. `drawn` takes results of `stretched` from `detail-review`, for a mark that asks for a measure nobody has redrawn. `as` names the own part a new part should look like.
- Open model: `inArchicad(mine, taken, { note }).change` goes to `cad-change` `act: preview`. New texts take the layer, font and size of the texts that are there; changed ones keep theirs.
- DXF: write `inDxf(bytes, mine, taken).bytes` to `/workspace/out/` under a new name. `drawnAsOutline` counts new parts that came without a hatch.
- Both work on the drawing as it was read. If it was changed since, read it again.
- Afterwards read the detail again and compare it with the return once more: what is left in the list is what was not taken over. Say it.
- Dimensions in the open model are not changed. If one lies at a changed place, say which measure to check.$s_eeacd0a2$,
  $s_5c119669${"title":"Take over a return"}$s_5c119669$::jsonb,
  true, 'always', 'c99a138a5bc3dfff878f673325938c976940f604d13d33751dae30a8aa4e5bb4', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_d2dccd6d$---
name: detail-returns
description: A detail came back from a structural engineer, a specialist planner or a contractor, as a PDF with comments and marks or as a changed DXF? Lists each change against the own detail, marks conflicts, and takes over what the person chooses.
metadata:
  title: Take over a return
---

# Take over a return

Somebody sent a detail back with changes. You find every one, say what it does to the own planning, and take over only what the person chooses. Read `detail-review` first: its scripts read the drawings. For the open model read `open-model` too: it says how a change is proposed.

## Compare

```js
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js"
import { readReturn, listed } from "/workspace/skills/detail-returns/scripts/compare.js"
export default async () => {
  const mine = await readDetail({ file: "/workspace/in/own.dxf" }) // or { read, drawing: "D-04" } for the open model
  return listed(await readReturn(mine, { file: "/workspace/in/return.pdf", scale: 10 }))
}
```

- The own detail is the one that counts today. Best is the drawing in the open model or its DXF: a PDF can be compared, but nothing can be drawn into it.
- `changes` are redrawn places, each with a key. `layer` is a thickness, `outline` an edge that moved, `moved` a part that went as a whole, `shape` a new outline, `part` a new or missing part, `text` and `lines` the rest. `goesAlong` are parts that follow; one with `before` and `after` got another thickness too, so name it.
- `marks` are comments and drawn marks of a PDF, with what they say, on which words they lie and which parts are `near`. You read what they ask for. A mark without words, or one that can mean two things, is a question to the person or to whoever set it.
- Look at the page yourself as well. Handwriting and printed marks in a scan are found by nobody but you.
- `laid` says how the two drawings were laid over each other. `orElse` are other ways that nearly fit: if a list looks odd, or the return was moved and several changes have the same size, give two matching places as `match`.
- It is refused when the drawings hardly meet. Then the scale may be wrong, or a shop drawing shows something else: look at both and give `match`, or compare by eye and say so.
- `notFound`, `linesNotCompared` and `textsOutside` are what was not compared. Say it when it matters. Differences below `room` in mm are not listed.
- A DWG cannot be read: ask for a DXF of it. An IFC is a model, not a detail: say so.

## Weigh it

```js
import { takenOver, conflicts } from "/workspace/skills/detail-returns/scripts/takeover.js"
const taken = takenOver(mine, found, { changes: ["C1"], texts: { T2: "Stahlbeton 25 cm" } })
conflicts(mine, taken, { roles, limits, inside, outside }) // the options of `measured` in detail-review
```

- Try each change alone. `conflicts` are findings the own detail did not have. `opens` and `overlaps` are parts that no longer fit each other, `labelsToChange` words that are now wrong.
- Look up what a change touches in the building law and standards you can search and in the office's own rules, with its source. Without a source it is a question.
- `reaches` means that the outer edge of the detail moves. Other drawings show that edge too: look at the elevation, the section or the neighbouring detail, and name the drawing it contradicts.
- A change against a decision that is noted in the project is a conflict too. Say who decided what.

## List and ask

List every change in the chat, numbered as in the drawing: the place, before and after, who asked for it, and the conflict if there is one. Then ask which ones to take over. Offer to ask the sender back where something contradicts the planning, and write that question as a draft; the person sends it.

Nothing is taken over that was not chosen, also not when it looks harmless.

## Take over

```js
import { inArchicad, inDxf } from "/workspace/skills/detail-returns/scripts/takeover.js"
```

- `changes` are the chosen keys. `texts` are new words for an own text, by its key. `add` is `[{ text, tip, at }]` for a new text. `drawn` takes results of `stretched` from `detail-review`, for a mark that asks for a measure nobody has redrawn. `as` names the own part a new part should look like.
- Open model: `inArchicad(mine, taken, { note }).change` goes to `cad-change` `act: preview`. New texts take the layer, font and size of the texts that are there; changed ones keep theirs.
- DXF: write `inDxf(bytes, mine, taken).bytes` to `/workspace/out/` under a new name. `drawnAsOutline` counts new parts that came without a hatch.
- Both work on the drawing as it was read. If it was changed since, read it again.
- Afterwards read the detail again and compare it with the return once more: what is left in the list is what was not taken over. Say it.
- Dimensions in the open model are not changed. If one lies at a changed place, say which measure to check.
$f_d2dccd6d$, 'UTF8'), 4962, 'd2dccd6d7b3e3490dfdab2a69a9c4c9f6d7dceb2b173ea940929a44de4c8ae26', true),
  ('scripts/compare.js', convert_to($f_83111d1e$import { readFile } from "node:fs/promises";
import { boxOf, cross, distance, dot, edgesOf, minus, outlinesOf, pointsOf, round, roundPoint, sidesOf, signedArea, toShape, nearestOn, placeIn } from "/workspace/skills/detail-review/scripts/geometry.js";
import { fits, groupsOf, readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { mapShape } from "/workspace/skills/detail-review/scripts/variant.js";
import { sampleDxf } from "/workspace/skills/detail-review/scripts/sample-detail.js";
import { marksIn, marksOf } from "/workspace/skills/detail-returns/scripts/marks.js";
import { changedShapes } from "/workspace/skills/detail-returns/scripts/sample-return.js";

const MOST_CORNERS = 1500;
const MOST_LINES = 300;
const ENOUGH = 4;
const SHARE = 0.25;
const FIXED = 5;
const RIVAL = 0.4;
const kindOf = (detail) => (detail.window ? "model" : detail.page ? "pdf" : "dxf");
const toleranceOf = (...details) => Math.max(1, ...details.map(({ page }) => (page ? page.factor * 0.15 : 0)));
const normal = (text) => text.replace(/\s+/g, " ").trim();
const same = (a, b, room) => Math.abs(a[0] - b[0]) <= room && Math.abs(a[1] - b[1]) <= room;
const nothing = [0, 0];

/** A ring without repeated and in-between corners, counter-clockwise. */
function simple(ring) {
  const own = ring.filter((corner, index) => distance(corner, ring[(index + 1) % ring.length]) > 0.05);
  const bends = own.filter((corner, index) => { const [a, b] = [own.at(index - 1), own[(index + 1) % own.length]]; return Math.abs(cross(minus(corner, a), minus(b, corner))) > 0.05 * distance(a, b) || dot(minus(corner, a), minus(b, corner)) < 0; });
  return signedArea(bends) < 0 ? bends.reverse() : bends;
}

function cornersOf(detail) {
  const own = detail.parts.flatMap((part) => outlinesOf(part).flatMap(simple));
  const all = own.length >= ENOUGH ? own : detail.lines.filter((line) => !line.round).flatMap(pointsOf);
  return all.length > MOST_CORNERS ? all.filter((_, index) => index % Math.ceil(all.length / MOST_CORNERS) === 0) : all;
}

/** Every way to lay one drawing over the other, with the number of corners that then meet, the best first. */
function layings(mine, theirs, room) {
  const cell = 2 * room;
  const votes = new Map();
  for (const a of mine) for (const b of theirs) { const key = `${Math.round((a[0] - b[0]) / cell)},${Math.round((a[1] - b[1]) / cell)}`; votes.set(key, (votes.get(key) ?? 0) + 1); }
  const met = (by) => mine.filter((corner) => theirs.some((other) => same(corner, [other[0] + by[0], other[1] + by[1]], room)));
  const refined = (by) => { const steps = met(by).map((corner) => { const near = theirs.map((other) => minus(minus(corner, other), by)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0]; return near; }); const middle = (axis) => steps.map((one) => one[axis]).sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 0; return [by[0] + middle(0), by[1] + middle(1)]; };
  const best = [...votes].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key]) => key.split(",").map((value) => Number(value) * cell));
  const found = [];
  for (const start of [nothing, ...best]) { const by = refined(start); const meet = met(by).length; if (meet && !found.some((one) => distance(one.by, by) < 2 * room)) found.push({ by, meet }); }
  return found.sort((a, b) => b.meet - a.meet);
}

/** The ways the return can lie on the own detail, the likeliest first. Never guessed where the drawings hardly meet. */
export function laidOver(mine, theirs, { match } = {}) {
  const room = toleranceOf(mine, theirs);
  if (match) return [{ by: minus(match[0], match[1]), from: "given" }];
  const [own, other] = [cornersOf(mine), cornersOf(theirs)];
  const found = layings(own, other, room);
  const least = Math.max(ENOUGH, SHARE * Math.min(own.length, other.length));
  const still = kindOf(mine) === kindOf(theirs) && found.find(({ by, meet }) => Math.hypot(...by) <= room && meet >= least);
  if (still) return [{ ...still, of: own.length, from: "same place" }];
  if (!found.length || found[0].meet < least) throw new Error(`The two drawings hardly meet: ${found[0]?.meet ?? 0} of ${own.length} corners.${theirs.doubt ? ` The labels of the return name ${theirs.doubt.times} times what is drawn, so its scale or unit may be wrong.` : ""} Look at both. If it is the same detail, give match: [place in the own detail, the same place in the return] in mm, else say that it shows something else.`);
  return found.filter(({ meet }) => meet >= Math.max(ENOUGH, RIVAL * found[0].meet)).slice(0, 4).map((one) => ({ ...one, of: own.length, from: "corners" }));
}

const shifted = (detail, by) => {
  const move = ([x, y]) => [x + by[0], y + by[1]];
  const all = (list) => list.map((one) => mapShape(one, move));
  const parts = all(detail.parts);
  return { ...detail, parts, lines: all(detail.lines), leaders: all(detail.leaders), notes: detail.notes.map((note) => ({ ...mapShape(note, move), box: note.box.map(move), ...(note.parts ? { parts: note.parts.map((part) => parts[detail.parts.indexOf(part)]) } : {}) })), dimensions: all(detail.dimensions), box: boxOf([[detail.box[0], detail.box[1]], [detail.box[2], detail.box[3]]].map(move)) };
};

/** For two rings with the same number of corners, how far each corner went. */
function steps(ring, other) {
  if (ring.length !== other.length) return null;
  const turns = other.map((_, turn) => ring.map((corner, index) => minus(other[(index + turn) % other.length], corner)));
  const cost = (list) => list.reduce((sum, [x, y]) => sum + x * x + y * y, 0);
  return turns.sort((a, b) => cost(a) - cost(b))[0];
}

/** What happened to a part between two drawings, and a function that sends any point on its outline to its new place. */
function stepOf(part, other, room) {
  const [rings, others] = [outlinesOf(part).map(simple), outlinesOf(other).map(simple)];
  const went = rings.length === others.length ? rings.map((ring, index) => steps(ring, others[index])) : [null];
  if (went.includes(null)) return { did: "reshaped" };
  const all = went.flat();
  const far = all.filter((step) => Math.hypot(...step) > room);
  if (!far.length) return null;
  const alike = far.every((step) => same(step, far[0], room));
  const sides = rings.flatMap((ring, index) => sidesOf(ring).map((side, at) => ({ side, from: went[index][at], to: went[index][(at + 1) % ring.length] })));
  const follow = (point) => {
    const best = sides.map((one) => { const spot = nearestOn(one.side, point); return { ...one, spot, away: distance(spot, point) }; }).sort((a, b) => a.away - b.away)[0];
    if (best.away > room) return null;
    const share = distance(best.side[0], best.spot) / distance(...best.side);
    return best.from.map((value, axis) => value + (best.to[axis] - value) * share);
  };
  const by = [0, 1].map((axis) => far.reduce((sum, step) => sum + step[axis], 0) / far.length);
  return { did: !alike ? "reshaped" : far.length === all.length ? "moved" : "stretched", by: alike ? by : null, follow, edges: sides.filter(({ from, to }) => [from, to].every((step) => Math.hypot(...step) > room)).map(({ side }) => side) };
}

function pairsOf(mine, theirs, room) {
  const sameKind = kindOf(mine) === kindOf(theirs);
  const size = Math.hypot(mine.box[2] - mine.box[0], mine.box[3] - mine.box[1]);
  const facts = (part) => { const box = boxOf(part.corners); return { part, box, wide: box[2] - box[0], high: box[3] - box[1], corners: outlinesOf(part).flatMap(simple), words: new Set((part.labels ?? []).map(({ text }) => normal(text).replace(/[\d.,]+/g, "#"))) }; };
  const [own, other] = [mine.parts.map(facts), theirs.parts.map(facts)];
  const pairs = own.flatMap((a) => other.flatMap((b) => {
    const overlap = Math.max(0, Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0])) * Math.max(0, Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]));
    const shared = overlap / (a.wide * a.high + b.wide * b.high - overlap);
    const meet = a.corners.filter((corner) => b.corners.some((one) => same(corner, one, room))).length / Math.max(a.corners.length, b.corners.length);
    const near = Math.max(0, 1 - Math.hypot((a.box[0] + a.box[2] - b.box[0] - b.box[2]) / 2, (a.box[1] + a.box[3] - b.box[1] - b.box[3]) / 2) / (0.25 * size));
    const [wide, high] = [Math.abs(a.wide - b.wide) <= room, Math.abs(a.high - b.high) <= room];
    const alike = sameKind && a.part.layer === b.part.layer && a.part.fill === b.part.fill;
    const named = [...a.words].some((word) => b.words.has(word));
    const congruent = wide && high && a.corners.length === b.corners.length;
    if (!(shared > 0.25 || meet >= 0.5 || (near > 0 && (named || congruent)) || (near > 0.8 && alike && (wide || high)))) return [];
    return [{ a: a.part, b: b.part, score: shared + meet + (congruent ? 0.5 * near : 0) + (named ? 0.4 : 0) + (alike ? 0.3 : 0) + 0.2 * near }];
  })).sort((a, b) => b.score - a.score);
  const [left, right] = [new Set(mine.parts), new Set(theirs.parts)];
  const matched = pairs.filter(({ a, b }) => left.has(a) && right.has(b) && left.delete(a) && right.delete(b));
  return { matched, gone: [...left], added: [...right] };
}

const touching = (first, second) => first.some(([a, b]) => second.some(([c, d]) => [a, b].some((point) => distance(point, nearestOn([c, d], point)) < 1) || [c, d].some((point) => distance(point, nearestOn([a, b], point)) < 1)));

const thick = (part) => part.thicknesses[0]?.mm ?? null;
/** Whether a layer has another thickness than before, which also counts where it changed on more than one side. */
const grew = ({ did, a, b, follow }) => did !== "moved" && !!follow && thick(a) !== thick(b);

/** Parts that went the same way and touch where they moved are one change: thicker insulation and all that lies on it. */
function together(items, room) {
  const groups = [];
  for (const item of items) {
    const near = item.by ? groups.filter((group) => group.some((one) => one.by && same(one.by, item.by, room) && touching(one.edges, item.edges))) : [];
    for (const one of near) groups.splice(groups.indexOf(one), 1);
    groups.push([item, ...near.flat()]);
  }
  return groups.map((group) => group.sort((a, b) => Number(grew(b)) - Number(grew(a)) || Number(a.did === "moved") - Number(b.did === "moved") || a.at - b.at));
}

const WAYS = [["right", "left"], ["up", "down"]];
const wayOf = ([x, y]) => { const names = [x, y].map((value, axis) => (Math.abs(value) > 0.5 ? WAYS[axis][value > 0 ? 0 : 1] : null)); return names.filter(Boolean).join(" and "); };
const shortOf = (part) => ({ part: part.key, ...(part.labels?.length ? { label: part.labels[0].text } : {}), ...(part.fill || part.layer ? { drawnAs: [part.layer, part.fill].filter(Boolean).join(", ") } : {}) });

/** Follows the changed parts with everything that is drawn on their edges, so that an outline over a hatch is no change of its own. */
export function followed(shape, groups) {
  const points = pointsOf(shape.points ? { points: shape.points } : shape);
  const moves = points.map((point) => groups.flat().map(({ follow }) => follow?.(point)).filter(Boolean).sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0]);
  if (!moves.some((step) => step && Math.hypot(...step) > 0.01)) return null;
  return (point) => { const at = points.findIndex((one) => distance(one, point) < 0.01); const step = moves[at]; return step ? [point[0] + step[0], point[1] + step[1]] : point; };
}

function linesChanged(mine, theirs, groups, room) {
  const after = mine.lines.map((line) => ({ line, now: { ...line, points: line.points.map(followed(line, groups) ?? ((point) => point)) } }));
  const cell = 4 * room;
  const cells = new Map();
  theirs.lines.forEach((line) => { const key = line.points[0].map((value) => Math.round(value / cell)).join(); cells.set(key, [...(cells.get(key) ?? []), { line, points: line.points }]); const back = [...line.points].reverse(); const other = back[0].map((value) => Math.round(value / cell)).join(); cells.set(other, [...(cells.get(other) ?? []), { line, points: back }]); });
  const taken = new Set();
  const gone = after.filter(({ now }) => {
    const [column, row] = now.points[0].map((value) => Math.round(value / cell));
    for (const x of [column - 1, column, column + 1]) for (const y of [row - 1, row, row + 1]) for (const { line, points } of cells.get([x, y].join()) ?? []) if (!taken.has(line) && points.length === now.points.length && points.every((point, index) => same(point, now.points[index], room))) { taken.add(line); return false; }
    return true;
  }).map(({ line }) => ({ ...line, was: "gone" }));
  const added = theirs.lines.filter((line) => !taken.has(line)).map((line) => ({ ...line, was: "new" }));
  const all = [...gone, ...added];
  const clusters = all.length > MOST_LINES ? [all] : all.length ? groupsOf(all, 0.02 * Math.hypot(mine.box[2] - mine.box[0], mine.box[3] - mine.box[1])).map(({ areas }) => areas) : [];
  return clusters.map((lines) => {
    const [fresh, old] = [lines.filter(({ was }) => was === "new"), lines.filter(({ was }) => was === "gone")];
    const [left, low, right, high] = boxOf(lines.flatMap(pointsOf));
    return { kind: "lines", added: fresh.length, gone: old.length, at: roundPoint([(left + right) / 2, (low + high) / 2]), size: [Math.round(right - left), Math.round(high - low)], ...(fresh.some(({ layer }) => layer) ? { layers: [...new Set(fresh.map(({ layer }) => layer))] } : {}), ...(fresh.some(({ colour }) => colour) ? { colours: [...new Set(fresh.map(({ colour }) => colour))] } : {}), own: { lines: fresh, gone: old } };
  });
}

const vivid = (colour) => { const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt((colour ?? "#000000").slice(at, at + 2), 16)); return Math.max(r, g, b) - Math.min(r, g, b) > 100; };

/** Lines in a strong colour in a drawing that is otherwise not coloured: most likely marks that were printed into the page. */
function colouredLines(theirs) {
  const found = theirs.lines.filter(({ colour }) => vivid(colour));
  if (!found.length || found.length > 0.3 * theirs.lines.length || found.length > MOST_LINES) return [];
  return groupsOf(found, 0.02 * Math.hypot(theirs.box[2] - theirs.box[0], theirs.box[3] - theirs.box[1])).map(({ areas, box: [left, low, right, high] }) => ({ kind: "lines", added: areas.length, gone: 0, at: roundPoint([(left + right) / 2, (low + high) / 2]), size: [Math.round(right - left), Math.round(high - low)], colours: [...new Set(areas.map(({ colour }) => colour))], own: { lines: areas, gone: [] } }));
}

function textsChanged(mine, theirs) {
  const words = (note) => normal(note.text);
  const [own, other] = [new Set(mine.notes), new Set(theirs.notes)];
  const middle = (note) => { const [left, low, right, high] = boxOf(note.box); return [(left + right) / 2, (low + high) / 2]; };
  const take = (list) => list.sort((a, b) => a.away - b.away).filter(({ a, b }) => own.has(a) && other.has(b) && own.delete(a) && other.delete(b));
  take(mine.notes.flatMap((a) => theirs.notes.filter((b) => words(a) === words(b)).map((b) => ({ a, b, away: distance(middle(a), middle(b)) }))));
  const holds = (whole, part) => words(whole).includes(words(part));
  for (const note of [...other]) if ([...own].some((one) => holds(one, note))) other.delete(note);
  for (const note of [...own]) if (theirs.notes.length && [...own].includes(note) && note.text.split("\n").length > 1 && note.text.split("\n").every((row) => theirs.notes.some((one) => holds(one, { text: row })))) own.delete(note);
  const near = ({ size }) => 2.5 * size;
  const changed = take([...own].flatMap((a) => [...other].flatMap((b) => {
    const away = Math.min(distance(middle(a), middle(b)), distance(a.box[0], b.box[0]), a.tip && b.tip && !same(a.at, b.at, 1e6) ? distance(a.tip, b.tip) : Infinity);
    return away <= near(a) ? [{ a, b, away }] : [];
  })));
  return { changed, gone: [...own], added: [...other] };
}

/**
 * Everything in which a return differs from the own detail.
 * mine, theirs   details from `readDetail` in detail-review; theirs may stand anywhere on its sheet
 * match          [place in mine, the same place in theirs] in mm, only where the drawings do not find each other
 * Each change has a key C1.. and a kind: layer, outline, moved or shape for parts, part for a new or missing one, text, lines.
 * `own` holds what `takenOver` needs. `reaches` says how far the change moves the outer edge of the detail, where other drawings show it too.
 */
export function compared(mine, theirs, options = {}) {
  const room = toleranceOf(mine, theirs);
  const sameKind = kindOf(mine) === kindOf(theirs);
  const [laid, ...others] = laidOver(mine, theirs, options).map((one) => {
    const other = shifted(theirs, one.by);
    const steps = pairsOf(mine, other, room).matched.flatMap(({ a, b }) => { const step = stepOf(a, b, room); return step ? [{ ...step, a, b }] : []; });
    return { ...one, other, effort: together(steps, room).length + steps.filter(({ did }) => did === "reshaped").length + (one.of ? FIXED * (1 - one.meet / one.of) : 0) };
  }).sort((a, b) => a.effort - b.effort || b.meet - a.meet);
  const { other } = laid;
  const rivals = others.filter(({ effort }) => effort <= laid.effort + 1);
  const margin = 0.15 * Math.hypot(mine.box[2] - mine.box[0], mine.box[3] - mine.box[1]);
  const frame = boxOf([...mine.parts.flatMap(pointsOf), ...mine.notes.flatMap(({ box }) => box)]);
  const here = ([x, y]) => x >= frame[0] - margin && x <= frame[2] + margin && y >= frame[1] - margin && y <= frame[3] + margin;
  const outside = other.notes.filter(({ at }) => !here(at)).length;
  const seen = sameKind ? other : { ...other, notes: other.notes.filter(({ at }) => here(at)), parts: other.parts.filter(({ corners }) => corners.some(here)), lines: other.lines.filter(({ points }) => points.some(here)) };
  const { matched, gone, added } = pairsOf(mine, seen, room);
  const items = matched.flatMap(({ a, b }) => { const step = stepOf(a, b, room); return step ? [{ ...step, a, b, at: mine.parts.indexOf(a) }] : []; });
  const groups = together(items, room);
  const texts = textsChanged(mine, seen);
  const box = boxOf(mine.parts.flatMap(({ corners }) => corners));
  const changes = groups.map((group) => {
    const [first] = group;
    const moved = new Map(group.map((one) => [one.a, one.b]));
    const reach = boxOf(mine.parts.flatMap((part) => (moved.get(part) ?? part).corners)).map((value, side) => round(side < 2 ? box[side] - value : value - box[side]));
    const reaches = Object.fromEntries(["left", "down", "right", "up"].map((side, index) => [side, reach[index]]).filter(([, by]) => Math.abs(by) > room));
    const said = texts.changed.filter(({ a, b }) => (b.parts ?? []).length === 1 && group.some((one) => one.b === b.parts[0] && (a.parts ?? []).includes(one.a) && one.b.labels.some(({ note, named }) => note === b.ids[0] && fits(one.b.thicknesses[0], named) && !fits(one.a.thicknesses[0], named))));
    for (const one of said) texts.changed.splice(texts.changed.indexOf(one), 1);
    const thicker = grew(first);
    return {
      kind: thicker ? "layer" : first.did === "reshaped" ? "shape" : first.did === "moved" ? "moved" : "outline", ...shortOf(first.a), ...(thicker ? { before: thick(first.a), after: thick(first.b) } : {}),
      ...(first.by ? { by: round(Math.hypot(...first.by)), way: wayOf(first.by) } : {}), ...(group.length > 1 ? { goesAlong: group.slice(1).map((one) => ({ ...shortOf(one.a), did: one.did, ...(grew(one) ? { before: thick(one.a), after: thick(one.b) } : {}) })) } : {}),
      ...(said.length ? { texts: said.map(({ a, b }) => ({ before: a.text, after: b.text })) } : {}), ...(Object.keys(reaches).length ? { reaches } : {}), at: roundPoint(placeIn(first.a)), own: { group, texts: said },
    };
  });
  const lines = sameKind ? linesChanged(mine, seen, groups, room) : colouredLines(seen);
  const list = [
    ...changes,
    ...(sameKind ? gone.map((part) => ({ kind: "part", was: "gone", ...shortOf(part), thickness: thick(part), at: roundPoint(placeIn(part)), own: { remove: part } })) : []),
    ...(sameKind ? added.map((part) => ({ kind: "part", was: "new", ...shortOf(part), part: undefined, thickness: thick(part), at: roundPoint(placeIn(part)), own: { add: part } })) : []),
    ...texts.changed.map(({ a, b }) => ({ kind: "text", was: "changed", text: a.key, before: a.text, after: b.text, at: roundPoint(b.tip ?? b.at), own: { texts: [{ a, b }] } })),
    ...texts.added.map((note) => ({ kind: "text", was: "new", after: note.text, at: roundPoint(note.tip ?? note.at), own: { addText: note } })),
    ...texts.gone.map((note) => ({ kind: "text", was: "gone", text: note.key, before: note.text, at: roundPoint(note.tip ?? note.at), own: { removeText: note } })),
    ...lines,
  ].map((one, index) => ({ key: `C${index + 1}`, ...one }));
  return {
    laid: { by: roundPoint(laid.by), from: laid.from, ...(laid.of ? { meet: laid.meet, of: laid.of } : {}), ...(rivals.length ? { orElse: rivals.map(({ by }) => roundPoint(minus(by, laid.by))) } : {}) }, changes: list, theirs: other, room: round(room), unchanged: matched.length - items.length,
    ...(sameKind ? {} : { notFound: { inReturn: gone.map(shortOf), inMine: added.map((part) => ({ thickness: thick(part), at: roundPoint(placeIn(part)) })) }, linesNotCompared: true }), ...(sameKind || !outside ? {} : { textsOutside: outside }),
  };
}

/**
 * A return against the own detail: what was redrawn, and what was marked in the PDF.
 * mine      the own detail from `readDetail`
 * file      the return; `page`, `scale`, `millimetres` and `within` as in `readDetail`, `match` as in `compared`
 */
export async function readReturn(mine, { file, match, ...options }) {
  const bytes = typeof file === "string" ? new Uint8Array(await readFile(file)) : file;
  const isPdf = new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
  const marks = isPdf ? await marksOf(bytes, options.page) : [];
  let theirs;
  try { theirs = await readDetail({ ...options, file: bytes }); } catch (error) {
    if (!marks.length) throw error;
    return { changes: [], unplaced: marks.map(({ did, says, by, printed, answers, state }) => ({ did, says, by, ...(printed ? { onWords: printed } : {}), answers, ...(state ? { state } : {}) })), why: error.message };
  }
  const found = compared(mine, theirs, { match });
  return { ...found, marks: marksIn(mine, marks, theirs.page, found.laid.by) };
}

/** The changes and marks short enough to read and to list for the person. */
export const listed = ({ changes, marks = [], theirs, ...rest }) => ({ ...rest, changes: changes.map(({ own, ...one }) => one), marks });

export default async function () {
  const mine = await readDetail({ file: sampleDxf() });
  return listed(await readReturn(mine, { file: sampleDxf({ shapes: changedShapes() }) }));
}
$f_83111d1e$, 'UTF8'), 22782, '83111d1ec582933c48f2ef2c53b1063cc1d0f175b02c74006dacb75d52bce490', true),
  ('scripts/marks.js', convert_to($f_841e5dfc$import { PDFArray, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { boxOf, distance, roundPoint, toShape } from "/workspace/skills/detail-review/scripts/geometry.js";
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { openPdf, placed } from "/workspace/skills/detail-review/scripts/pdf.js";
import { samplePdf } from "/workspace/skills/detail-review/scripts/sample-detail.js";
import { markup } from "/workspace/skills/detail-returns/scripts/sample-return.js";

const NOT_A_MARK = new Set(["Link", "Widget", "Popup"]);
const NEAR = 30;
const flat = (list) => (list ? Array.from(list) : []);
const inPairs = (list) => flat(list).reduce((points, value, index, all) => (index % 2 ? points : [...points, [value, all[index + 1]]]), []);
const dated = (written) => { const [, year, month, day] = /^D:(\d{4})(\d\d)(\d\d)/.exec(written ?? "") ?? []; return year ? `${year}-${month}-${day}` : null; };

/** Where the line of a text note points, by the id of the note. Only the file itself says it. */
async function calloutsOf(bytes, page) {
  const file = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }).catch(() => null);
  const annotations = file?.getPage(page - 1).node.Annots();
  const tips = new Map();
  for (const reference of annotations?.asArray() ?? []) {
    const line = file.context.lookup(reference)?.lookupMaybe?.(PDFName.of("CL"), PDFArray);
    const points = inPairs(line?.asArray().map((one) => (one instanceof PDFNumber ? one.asNumber() : 0)));
    if (points.length && reference.objectNumber) tips.set(`${reference.objectNumber}R`, points[0]);
  }
  return tips;
}

function pointsIn(one) {
  if (one.quadPoints) return inPairs(one.quadPoints);
  if (one.vertices) return inPairs(one.vertices);
  if (one.lineCoordinates) return inPairs(one.lineCoordinates);
  if (one.inkLists) return one.inkLists.flatMap(inPairs);
  const [left, low, right, high] = one.rect;
  return [[left, low], [right, low], [right, high], [left, high]];
}

/**
 * The comments and drawn marks a person set on a page of a PDF, oldest first, in points of the page.
 * did      strikeout, highlight, freetext, text, ink, square, polygon, stamp and so on
 * says     what they wrote, `on` the printed words the mark lies on, `tip` where the line of a text note points
 * answers  the replies below it, and `state` where somebody set one, such as Accepted or Rejected
 */
export async function marksOf(bytes, page = 1) {
  const document = await openPdf(bytes);
  const found = (await (await document.getPage(page)).getAnnotations()).filter(({ subtype, hidden }) => !NOT_A_MARK.has(subtype) && !hidden);
  const tips = found.some(({ subtype }) => subtype === "FreeText") ? await calloutsOf(bytes, page) : new Map();
  const own = found.map((one) => ({
    id: one.id, did: one.subtype.toLowerCase(), says: one.contentsObj?.str.trim() ?? "", by: one.titleObj?.str ?? "", on: dated(one.modificationDate ?? one.creationDate), replyTo: one.inReplyTo ?? null, state: one.state ?? null,
    printed: one.overlaidText?.trim() ?? "", points: pointsIn(one), tip: tips.get(one.id) ?? null,
  }));
  const rootOf = (one) => { let root = one; for (let step = 0; step < own.length && root.replyTo; step += 1) root = own.find(({ id }) => id === root.replyTo) ?? { ...root, replyTo: null }; return root.id; };
  return own.filter((one) => rootOf(one) === one.id).map(({ replyTo, ...one }) => {
    const answers = own.filter((other) => other.id !== one.id && rootOf(other) === one.id);
    return { ...one, answers: answers.filter(({ says, state }) => says && !state).map(({ says, by }) => ({ says, by })), state: answers.findLast(({ state }) => state)?.state ?? one.state };
  }).sort((a, b) => (a.on ?? "").localeCompare(b.on ?? ""));
}

/** The marks with their place in the detail in mm, and the parts and texts of the detail they belong to. */
export function marksIn(detail, marks, page, moved = [0, 0]) {
  const inside = (point) => { const [x, y] = placed(page.upright, point); return [x * page.factor + moved[0], y * page.factor + moved[1]]; };
  return marks.map(({ points, tip, id, printed, on: date, answers, state, ...one }) => {
    const own = points.map(inside);
    const [left, low, right, high] = boxOf(own);
    const middle = [(left + right) / 2, (low + high) / 2];
    const at = tip ? inside(tip) : middle;
    const spots = tip ? [at] : [middle, ...own];
    const reach = Math.max(NEAR, page.scale * 2);
    const near = detail.parts.map((part) => ({ part, away: Math.min(...spots.map((spot) => toShape(spot, part))) })).filter(({ away }) => away <= reach).sort((a, b) => a.away - b.away).slice(0, 3);
    const texts = detail.notes.filter(({ box }) => { const [a, b, c, d] = boxOf(box); return left < c && right > a && low < d && high > b; });
    return {
      ...one, ...(date ? { date } : {}), at: roundPoint(at), ...(tip ? { written: roundPoint(middle) } : {}), size: [Math.round(right - left), Math.round(high - low)],
      ...(printed ? { onWords: printed } : {}), near: near.map(({ part }) => part.key), ...(texts.length ? { texts: texts.map(({ key }) => key) } : {}),
      ...(answers.length ? { answers } : {}), ...(state ? { state } : {}),
    };
  }).map((one, index) => ({ key: `M${index + 1}`, ...one }));
}

export default async function () {
  const bytes = await samplePdf({ edit: markup });
  const detail = await readDetail({ file: bytes });
  const marks = marksIn(detail, await marksOf(bytes), detail.page);
  return { marks, apart: distance(marks[0].at, marks[1].at) > 0 };
}
$f_841e5dfc$, 'UTF8'), 5577, '841e5dfc84b29014ff9b19708a5f2257596ae3d4fa4bb16d7acd1100feefd712', true),
  ('scripts/sample-return.js', convert_to($f_c1d50a43$import { mkdir, writeFile } from "node:fs/promises";
import { PDFHexString, PDFString } from "pdf-lib";
import { sampleDxf, samplePdf, sampleShapes } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const up = (corners, from, by) => corners.map(([x, y]) => [x, y > from ? y + by : y]);

/** The sample parapet as a structural engineer might send it back: 20 cm insulation, the parapet 5 cm higher, another anchor, a new text, one text gone. */
export function changedShapes() {
  const shapes = sampleShapes();
  const [concrete, roof, membrane, gravel, facade, metal] = shapes.areas;
  concrete.corners = up(concrete.corners, 700, 50);
  roof.corners = up(roof.corners, 300, 20);
  for (const one of [membrane, gravel]) one.corners = up(one.corners, 0, 20);
  facade.corners = up(facade.corners, 700, 50);
  metal.corners = up(metal.corners, 0, 50);
  const [grit, , insulation, slab, , sheet] = shapes.labels;
  grit.tip = [300, 455];
  insulation.text = "Dämmung 20 cm";
  slab.text = "Stahlbeton 22 cm C30/37";
  sheet.tip = [2150, 851];
  shapes.labels.push({ text: "Blech 2 mm, gekantet", at: [2300, 750], tip: [2190, 851] });
  return shapes;
}

/** Marks as a PDF reader sets them: a struck word, a text with a line to its place, a drawn cloud without words. */
export function markup({ pdf, page, point }) {
  const add = (one) => page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: "Annot", T: PDFHexString.fromText("Statik"), M: PDFString.of("D:20260302101500Z"), ...one })));
  const [x, y] = point([1200, 1070]);
  add({ Subtype: "StrikeOut", Rect: [x, y - 2, x + 80, y + 9], QuadPoints: [x, y + 9, x + 80, y + 9, x, y - 2, x + 80, y - 2], C: [1, 0, 0], Contents: PDFHexString.fromText("Stahlbeton 25 cm") });
  const [a, b] = point([2300, 200]);
  const tip = point([2100, 300]);
  add({ Subtype: "FreeText", Rect: [a, b, a + 110, b + 14], CL: [...tip, a, b + 7], DA: PDFString.of("/Helv 9 Tf 1 0 0 rg"), Contents: PDFHexString.fromText("Dübel M12 statt M10") });
  const cloud = [[1700, 700], [2250, 700], [2250, 900], [1700, 900]].flatMap(point);
  add({ Subtype: "Polygon", Rect: [...cloud.slice(0, 2), ...cloud.slice(4, 6)], Vertices: cloud, C: [1, 0, 0] });
}

export default async function () {
  await mkdir("/workspace/out", { recursive: true });
  await writeFile("/workspace/out/return.dxf", sampleDxf({ shapes: changedShapes() }));
  await writeFile("/workspace/out/return.pdf", await samplePdf({ edit: markup }));
  return ["return.dxf", "return.pdf"];
}
$f_c1d50a43$, 'UTF8'), 2512, 'c1d50a4394796002ccb0c28ba09d8a6da5d43cf7ac8e4c93be320c2f23a27142', true),
  ('scripts/takeover.js', convert_to($f_d73cad14$import { boxOf, distance, isInside, outlinesOf, pointsOf } from "/workspace/skills/detail-review/scripts/geometry.js";
import { changedDxf } from "/workspace/skills/detail-review/scripts/dxf.js";
import { inMetres, sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";
import { measured } from "/workspace/skills/detail-review/scripts/check.js";
import { fits, partOf, readDetail, thicknessNamed } from "/workspace/skills/detail-review/scripts/detail.js";
import { changedInPlace, mapShape, misfits, picked } from "/workspace/skills/detail-review/scripts/variant.js";
import { sampleDxf } from "/workspace/skills/detail-review/scripts/sample-detail.js";
import { followed, listed, readReturn } from "/workspace/skills/detail-returns/scripts/compare.js";
import { changedShapes } from "/workspace/skills/detail-returns/scripts/sample-return.js";

const idOf = ({ id }) => id.replace(/#\d+$/, "");
const middleOf = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Labels and dimensions go with the part they point at. */
function attached(mine, groups, moves) {
  const wayAt = (point) => {
    for (const { a, follow, by, did } of groups.flat()) {
      const edge = follow?.(point);
      if (edge) return edge;
      if (did === "moved" && isInside(point, a)) return by;
    }
    return null;
  };
  const go = (point) => { const by = wayAt(point); return by && Math.hypot(...by) > 0.01 ? [point[0] + by[0], point[1] + by[1]] : point; };
  for (const note of mine.notes) if (note.tip && go(note.tip) !== note.tip) {
    const end = mine.leaders.find((line) => line.points.some((point) => distance(point, note.tip) < 0.1));
    if (end) moves.set(idOf(end), (point) => (distance(point, note.tip) < 0.1 ? go(note.tip) : point));
    else moves.set(idOf(note), (point) => (distance(point, note.tip) < 1 ? go(note.tip) : point));
  }
  for (const one of mine.dimensions) if (one.id && [one.from, one.to].some((point) => go(point) !== point)) moves.set(idOf(one), go);
  for (const line of mine.lines) { const move = followed(line, groups); if (move) moves.set(idOf(line), move); }
}

/**
 * The own detail with the chosen changes in it. Nothing is taken that is not named in `changes`.
 * changes   keys from the list: ["C1", "C3"]
 * texts     new words for a text of the own detail, by its key: { T2: "Stahlbeton 25 cm" }, for what somebody wrote as a mark
 * add       new texts with a line to their place: [{ text, tip: [x, y], at: [x, y] }], for a mark too
 * drawn     results of `stretched` from detail-review, for a mark that asks for a measure nobody has redrawn
 * as        for a new part, the own part whose hatch and layer it takes: { C5: "P3" }
 * Read `opens`, `overlaps`, `labelsToChange` and `untouched` before showing the card.
 */
export function takenOver(mine, found, { changes = [], texts = {}, add = [], drawn = [], as = {} }) {
  const chosen = changes.map((key) => { const one = found.changes.find((other) => other.key === key); if (!one) throw new Error(`There is no change ${key}. There are ${found.changes.map((other) => other.key).join(", ") || "none"}.`); return one; });
  const groups = chosen.flatMap(({ own }) => (own.group ? [own.group] : []));
  const drawnAnew = new Set(groups.flat().filter(({ did, follow }) => did === "reshaped" && !follow));
  const locked = groups.flat().find(({ a }) => a.locked);
  if (locked) throw new Error(`${locked.a.key} stands in a block and cannot be changed alone. Ask for the drawing with its blocks exploded.`);
  const moves = new Map();
  for (const { a, follow } of groups.flat()) if (follow) moves.set(idOf(a), (point) => { const by = follow(point); return by ? [point[0] + by[0], point[1] + by[1]] : point; });
  attached(mine, groups, moves);
  for (const result of drawn) for (const [id, move] of result.moves) { const before = moves.get(id); if (before) throw new Error(`${[...mine.parts, ...mine.lines, ...mine.notes].find((one) => idOf(one) === id)?.key ?? id} would be changed twice: by a chosen change and by a stretched part. Take one of them, then read the detail again for the other.`); moves.set(id, move); }
  const words = new Map();
  const say = (note, text) => {
    if (note.ids.length > 1 && !note.text.includes("\n")) throw new Error(`The text ${note.key} is made of several texts. Change it by hand.`);
    const [rows, before] = [text.split("\n"), note.text.split("\n")];
    if (note.ids.length === 1) words.set(idOf(note), text);
    else if (rows.length === before.length) rows.forEach((row, index) => { if (row !== before[index]) words.set(note.ids[index], row); });
    else throw new Error(`The text ${note.key} is ${before.length} lines that stand alone in the drawing, and the new one has ${rows.length}. Give as many lines, separated by \\n.`);
  };
  for (const { own } of chosen) for (const { a, b } of own.texts ?? []) say(a, b.text);
  for (const [key, text] of Object.entries(texts)) { const note = mine.notes.find((one) => one.key === key); if (!note) throw new Error(`There is no text ${key}.`); say(note, text); }
  const remove = chosen.flatMap(({ own }) => (own.remove ? [own.remove] : own.removeText ? own.removeText.ids.map((id) => ({ ...own.removeText, id })) : own.gone ?? []));
  const leadersGone = chosen.flatMap(({ own }) => (own.removeText?.tip ? mine.leaders.filter((line) => line.points.some((point) => distance(point, own.removeText.tip) < 0.1)) : []));
  const parts = chosen.filter(({ own }) => own.add).map(({ key, own }) => { const like = as[key] ? partOf(mine, as[key]) : mine.parts.find((one) => one.layer === own.add.layer && one.fill === own.add.fill); if (!like) throw new Error(`${key} is a new part drawn as ${own.add.layer || "nothing"}, ${own.add.fill || "nothing"}, and the own detail has none like it. Ask what it is, and name an own part it should look like in as: { ${key}: "P1" }.`); return { part: own.add, like }; });
  const after = {
    ...mine,
    parts: mine.parts.map((part) => { if (remove.includes(part)) return part; const anew = [...drawnAnew].find(({ a }) => a === part); const move = moves.get(idOf(part)); return anew ? { ...part, corners: anew.b.corners, holes: anew.b.holes, thicknesses: anew.b.thicknesses } : move ? mapShape(part, move) : part; }),
    notes: mine.notes,
  };
  const { opens, overlaps } = misfits(mine, after);
  const removed = new Set(remove);
  const left = (keys) => keys.every((key) => !removed.has(partOf(mine, key)));
  const newWords = (note, text) => {
    const own = mine.notes.find(({ ids }) => ids.includes(note));
    const before = own.text.split("\n");
    const now = own.ids.length === 1 ? (words.get(own.ids[0]) ?? own.text).split("\n") : own.ids.map((id, index) => words.get(id) ?? before[index]);
    return before.length > 1 && before.includes(text) ? now[before.indexOf(text)] ?? "" : now.join(" ");
  };
  const labelsToChange = after.parts.flatMap((part, index) => (part === mine.parts[index] ? [] : (part.labels ?? []).flatMap(({ note, text }) => {
    const says = newWords(note, text);
    const now = thicknessNamed(says);
    return now && !fits(part.thicknesses[0], now) ? [{ part: part.key, text: mine.notes.find(({ ids }) => ids.includes(note)).key, says, drawnNow: part.thicknesses[0]?.mm ?? null }] : [];
  })));
  after.parts = after.parts.filter((part) => !removed.has(part)).map((part) => ({ ...part, labels: (part.labels ?? []).map((one) => { const text = newWords(one.note, one.text); return { ...one, text, named: thicknessNamed(text) }; }) }));
  after.box = boxOf(after.parts.flatMap(pointsOf));
  return {
    after, moves, words, anew: [...drawnAnew], remove: [...remove, ...leadersGone], parts, lines: chosen.flatMap(({ own }) => own.lines ?? []),
    add: [...chosen.flatMap(({ own }) => (own.addText ? [{ text: own.addText.text, at: own.addText.at, ...(own.addText.tip ? { tip: own.addText.tip } : {}) }] : [])), ...add],
    opens: opens.filter((one) => left(one.parts)), overlaps: overlaps.filter(left), labelsToChange, untouched: found.changes.filter(({ key }) => !changes.includes(key)).map(({ key }) => key),
  };
}

/** What contradicts the design or a limit only once the changes are in: the findings of `measured` that the own detail did not have. */
export function conflicts(mine, taken, options) {
  const nameOf = ({ kind, part, text, source }) => [kind, part, text, source].join("|");
  const before = measured(mine, options);
  return measured(taken.after, { ...options, roles: Object.fromEntries(Object.entries(options.roles ?? {}).filter(([key]) => taken.after.parts.some((part) => part.key === key) || key.startsWith("L"))) }).flatMap((one) => {
    const own = before.filter((other) => nameOf(other) === nameOf(one)).sort((a, b) => distance(a.at, one.at) - distance(b.at, one.at))[0];
    const [was, is] = [own?.mm ?? own?.percent ?? own?.insulation, one.mm ?? one.percent ?? one.insulation];
    if (own && Math.abs(was - is) < 1) return [];
    if (own && (one.short !== undefined ? one.short <= own.short : is >= was)) return [];
    return [{ ...one, ...(own ? { before: was } : {}) }];
  });
}

const modelOf = (mine, type, wants = () => true) => mine.notes.find((note) => note.type === type && wants(note)) ?? null;

/** The change for cad-change that puts the chosen changes into the detail window. New texts look like the texts the detail already has. `note` is the sentence on the card. */
export function inArchicad(mine, taken, { note }) {
  const databaseId = mine.window && { guid: mine.window.guid };
  const steps = changedInPlace(mine, taken, { note, texts: Object.fromEntries(taken.words) }).change.steps;
  const add = (command, list, item, own = true) => {
    const step = steps.find((one) => one.command === command);
    if (step) step.params[list].push(item); else steps.push({ command, params: { ...(own ? { databaseId } : {}), [list]: [item] }, note });
  };
  const outlineOf = ({ corners, holes = [] }) => ({ coordinates: corners.map(inMetres), ...(holes.length ? { holes: holes.map((hole) => ({ polygonOutline: hole.map(inMetres) })) } : {}) });
  for (const { a, b } of taken.anew) { if (a.type !== "Hatch") throw new Error(`${a.key} is a ${a.type}, and its new shape has other corners. It has to be drawn by hand.`); add("elements_modify_hatches", "hatchesWithDetails", { elementId: { guid: a.id }, ...outlineOf(b) }); }
  for (const { part, like } of taken.parts) { const { arcs, ...own } = picked(like.raw, "Hatch"); add("elements_create_hatches", "hatchesData", { ...own, ...outlineOf(part) }); }
  const line = mine.lines.find(({ type }) => type === "Line");
  for (const { points } of taken.lines) for (const [index, end] of points.slice(1).entries()) add("elements_create_line_elements", "linesData", { ...(line ? picked(line.raw, "Line") : {}), begCoordinate: inMetres(points[index]), endCoordinate: inMetres(end) });
  for (const { text, at, tip } of taken.add) {
    const label = tip && (modelOf(mine, "Label", ({ raw }) => raw.labelClass === "Text"));
    const model = label ?? modelOf(mine, "Text", ({ text: words }) => words.length > 3) ?? modelOf(mine, "Label");
    const own = model ? picked(model.raw, model.type) : {};
    if (label) add("elements_create_labels", "labelsData", { ...own, text, begCoordinate: inMetres(tip), midCoordinate: inMetres(at), endCoordinate: inMetres(at) });
    else {
      const layer = own.layerIndex === undefined ? {} : { layerIndex: own.layerIndex };
      add("elements_create_texts", "textsData", { ...(model?.type === "Text" ? own : layer), text, height: model?.paper ?? 2.5, coordinate: { ...inMetres(at), z: 0 } });
      if (tip) add("elements_create_line_elements", "linesData", { ...layer, begCoordinate: inMetres(at), endCoordinate: inMetres(tip) });
    }
  }
  const gone = taken.remove.map(({ id }) => ({ elementId: { guid: id } }));
  for (const one of gone) add("elements_delete_elements", "elements", one, false);
  const last = steps.findIndex(({ command }) => command === "elements_delete_elements");
  if (last >= 0) steps.push(...steps.splice(last, 1));
  return { change: steps.length ? { steps } : {} };
}

/** The own DXF with the chosen changes, as bytes for a new file. New texts take the style and layer of the texts the detail has. */
export function inDxf(bytes, mine, taken) {
  if (taken.anew.length) throw new Error(`${taken.anew.map(({ a }) => a.key).join(", ")} got other corners than before. A DXF cannot take that here: draw it by hand, or take it over in the open model.`);
  const texts = mine.notes.filter(({ size }) => size);
  const usual = texts.length ? middleOf(texts.map(({ size }) => size)) : 25;
  const model = texts.find(({ size, tip }) => size === usual && tip) ?? texts.find(({ size }) => size === usual);
  const shapes = [
    ...taken.add.flatMap(({ text, at, tip }) => [...text.split("\n").map((row, index) => ({ text: row, at: [at[0], at[1] - index * 1.5 * usual], size: usual })), ...(tip ? [{ points: [at, tip] }] : [])]),
    ...taken.lines.map(({ points }) => ({ points })),
    ...taken.parts.flatMap(({ part }) => outlinesOf(part).map((ring) => ({ points: [...ring, ring[0]] }))),
  ];
  const changed = changedDxf(bytes, mine.millimetres, { moves: taken.moves, texts: taken.words, remove: new Set(taken.remove.map(idOf)), ...(shapes.length ? { add: { layer: model?.layer ?? "0", like: model ? idOf(model) : undefined, shapes } } : {}) });
  return { bytes: changed, ...(taken.parts.length ? { drawnAsOutline: taken.parts.length } : {}) };
}

export default async function () {
  const bytes = sampleDxf();
  const mine = await readDetail({ file: bytes });
  const found = await readReturn(mine, { file: sampleDxf({ shapes: changedShapes() }) });
  const layer = found.changes.find(({ kind }) => kind === "layer");
  const taken = takenOver(mine, found, { changes: [layer.key] });
  const again = await readDetail({ file: inDxf(bytes, mine, taken).bytes });
  const rest = listed(await readReturn(again, { file: sampleDxf({ shapes: changedShapes() }) })).changes.map(({ kind, label, after }) => [kind, label ?? after]);
  const model = await readDetail({ read: sampleArchicad(), drawing: "D-04" });
  const card = inArchicad(model, takenOver(model, await readReturn(model, { file: sampleDxf({ shapes: changedShapes() }) }), { changes: ["C1"] }), { note: "Takes the insulation over." });
  return { opens: taken.opens, overlaps: taken.overlaps, labelsToChange: taken.labelsToChange, untouched: taken.untouched, rest, commands: card.change.steps.map(({ command }) => command) };
}
$f_d73cad14$, 'UTF8'), 14522, 'd73cad14ffdee0fd18dc6e0f633381d8bae443f30587ab552c2bbef93aa9c08d', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'detail-returns'
  AND "platform_skills"."revision" = 'c99a138a5bc3dfff878f673325938c976940f604d13d33751dae30a8aa4e5bb4'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'detail-returns' AND "created_by" = 'migration' AND "revision" = 'c99a138a5bc3dfff878f673325938c976940f604d13d33751dae30a8aa4e5bb4'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

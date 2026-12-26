-- 0409: the platform skill detail-model-match measures the 2D details
-- against the section of the model they were cut from, names what differs and which
-- side to correct, and changes the side the person chooses.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- detail-model-match: 6 files, revision b381c0569f825fa1a7ba14ca5e6ca9d7c324fd91183e9ea335b223a8b337d980
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'detail-model-match',
  $s_434df525$Do the 2D details still fit the Archicad model? Measures details against the section they were cut from, with layer thicknesses, edges and axes in millimetres, says which side to correct, and carries out what the person chooses.$s_434df525$,
  $s_36536f44$# Compare details with the model

Details are developed from sections and then live on their own. You find where detail and model no longer agree, say by how much, propose a side, and change only what the person chooses. Read `detail-review` first: its scripts read the drawings and draw the changes. Read `open-model` too: it says how a change is proposed.

## Measure

```js
import { matchAll } from "/workspace/skills/detail-model-match/scripts/all.js"
export default async () => matchAll(read, { scale: 10 })
```

`read` is the one from `detail-review`. One run may ask Archicad about 50 times, which is enough for some seven details: give the names in `later` to the next run as `only`.

- `differ` holds the details with findings, `fit` those that agree.
- `outdated` are details whose name says that they no longer count. They are not compared. Name them, and compare one with `also` if the person wants it.
- `ask` are variants, or two details with the same number. Which one counts is not to be guessed: ask once, then run it with `also`. If the project has a note about it, use that.
- `notCompared` says why. Where no marker leads to a detail, ask from which section it was developed and give it in `sections`: `{ "D-04": "A" }`. Where a window holds several drawings, ask which one counts and read it alone: `readDetail({ read, drawing: "D-04", within })`, then `matched`.

One detail, also a DXF of it:

```js
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js"
import { matched, listed } from "/workspace/skills/detail-model-match/scripts/match.js"
const detail = await readDetail({ read, drawing: "D-04", scale: 10 })
const found = await matched(read, detail) // a file needs { section: "A" }
listed(found)
```

## Read the findings

- `thickness`: a layer, with `detail` and `model` in mm. `layers` means the detail draws several layers where the model has one.
- `position`: a layer of the same thickness lies elsewhere. `edge`: a layer ends elsewhere, such as the top of a parapet. `axis`: an axis is drawn elsewhere than it stands.
- `axis` on a finding is the distance to the nearest axis in both. `goesAlong` only follows from the finding: do not count it.
- `onlyInDetail` is mostly right: metal, membranes and fixings are rarely in a model. `shiftedByThem` lies elsewhere only because of them. `onlyInModel` can be a layer somebody forgot in the detail.
- `checked` says how many layers of the detail met one of the model, and which drawn axes were found. `axesNotRead` means that the axes could not be read, as in Archicad 25. Say what was not compared.
- `laid.from` "faces" means that the detail does not lie where its marker says and was laid on the model by its faces. A shift of the whole detail is then not seen, and an edge can be measured from the wrong face: read the list against both drawings, and settle it with `match`. With `orElse` it fits in more than one place: look at both, and give `match` if the place is wrong.
- Differences up to `room`, 3 mm, are not listed.

## Propose

`propose` names a side only where the drawing gives a reason, with `why`. It is a first word, not the last: look for what the project has decided, such as the build-up catalogue, the energy certificate or a note, and let that lead. With no reason on either side, ask.

Give a list with the detail, the place, both measures and your proposal. Then say how many details fit, and which ones were not compared and why. For each finding the person chooses: adjust the model, adjust the detail, or leave it.

## Carry out

```js
import { detailAsModel, detailChange, modelChange, sameBuildUp } from "/workspace/skills/detail-model-match/scripts/adjust.js"
```

- Detail: `const result = detailAsModel(detail, found, "D1")`. Read `opens`, `overlaps` and `labelsToChange`, then `detailChange(detail, result, { note, texts }).change` for the open model, or `variantDxf` of `detail-review` for a DXF.
- Model: `modelChange(found, "D1", { guids, name, note }).change`. A thickness in a build-up needs a new composite with a `name` the person agrees to, because an overwritten one cannot be taken back.
- `await sameBuildUp(read, found, "D1")` are all elements with that build-up. Say how many there are, and ask whether all of them change or only the one in the section. Thicker walls move rooms, areas and dimensions: say it.
- Either goes to `cad-change` `act: preview`. The person sees everything on the card before it happens.
- What is refused with "by hand" stays with the person: say what to change and by how much.
- One change at a time per detail. Afterwards read and compare again: a finding that was carried out is gone.

## Say

- Say that the comparison sees only what the section cuts at the marker, not the rest of the building.
- A finding the person leaves on purpose stays: offer to keep it as a note of the project, and look there before the next comparison.$s_36536f44$,
  $s_f8963b09${"title":"Compare details with the model"}$s_f8963b09$::jsonb,
  true, 'always', 'b381c0569f825fa1a7ba14ca5e6ca9d7c324fd91183e9ea335b223a8b337d980', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_b2110904$---
name: detail-model-match
description: Do the 2D details still fit the Archicad model? Measures details against the section they were cut from, with layer thicknesses, edges and axes in millimetres, says which side to correct, and carries out what the person chooses.
metadata:
  title: Compare details with the model
---

# Compare details with the model

Details are developed from sections and then live on their own. You find where detail and model no longer agree, say by how much, propose a side, and change only what the person chooses. Read `detail-review` first: its scripts read the drawings and draw the changes. Read `open-model` too: it says how a change is proposed.

## Measure

```js
import { matchAll } from "/workspace/skills/detail-model-match/scripts/all.js"
export default async () => matchAll(read, { scale: 10 })
```

`read` is the one from `detail-review`. One run may ask Archicad about 50 times, which is enough for some seven details: give the names in `later` to the next run as `only`.

- `differ` holds the details with findings, `fit` those that agree.
- `outdated` are details whose name says that they no longer count. They are not compared. Name them, and compare one with `also` if the person wants it.
- `ask` are variants, or two details with the same number. Which one counts is not to be guessed: ask once, then run it with `also`. If the project has a note about it, use that.
- `notCompared` says why. Where no marker leads to a detail, ask from which section it was developed and give it in `sections`: `{ "D-04": "A" }`. Where a window holds several drawings, ask which one counts and read it alone: `readDetail({ read, drawing: "D-04", within })`, then `matched`.

One detail, also a DXF of it:

```js
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js"
import { matched, listed } from "/workspace/skills/detail-model-match/scripts/match.js"
const detail = await readDetail({ read, drawing: "D-04", scale: 10 })
const found = await matched(read, detail) // a file needs { section: "A" }
listed(found)
```

## Read the findings

- `thickness`: a layer, with `detail` and `model` in mm. `layers` means the detail draws several layers where the model has one.
- `position`: a layer of the same thickness lies elsewhere. `edge`: a layer ends elsewhere, such as the top of a parapet. `axis`: an axis is drawn elsewhere than it stands.
- `axis` on a finding is the distance to the nearest axis in both. `goesAlong` only follows from the finding: do not count it.
- `onlyInDetail` is mostly right: metal, membranes and fixings are rarely in a model. `shiftedByThem` lies elsewhere only because of them. `onlyInModel` can be a layer somebody forgot in the detail.
- `checked` says how many layers of the detail met one of the model, and which drawn axes were found. `axesNotRead` means that the axes could not be read, as in Archicad 25. Say what was not compared.
- `laid.from` "faces" means that the detail does not lie where its marker says and was laid on the model by its faces. A shift of the whole detail is then not seen, and an edge can be measured from the wrong face: read the list against both drawings, and settle it with `match`. With `orElse` it fits in more than one place: look at both, and give `match` if the place is wrong.
- Differences up to `room`, 3 mm, are not listed.

## Propose

`propose` names a side only where the drawing gives a reason, with `why`. It is a first word, not the last: look for what the project has decided, such as the build-up catalogue, the energy certificate or a note, and let that lead. With no reason on either side, ask.

Give a list with the detail, the place, both measures and your proposal. Then say how many details fit, and which ones were not compared and why. For each finding the person chooses: adjust the model, adjust the detail, or leave it.

## Carry out

```js
import { detailAsModel, detailChange, modelChange, sameBuildUp } from "/workspace/skills/detail-model-match/scripts/adjust.js"
```

- Detail: `const result = detailAsModel(detail, found, "D1")`. Read `opens`, `overlaps` and `labelsToChange`, then `detailChange(detail, result, { note, texts }).change` for the open model, or `variantDxf` of `detail-review` for a DXF.
- Model: `modelChange(found, "D1", { guids, name, note }).change`. A thickness in a build-up needs a new composite with a `name` the person agrees to, because an overwritten one cannot be taken back.
- `await sameBuildUp(read, found, "D1")` are all elements with that build-up. Say how many there are, and ask whether all of them change or only the one in the section. Thicker walls move rooms, areas and dimensions: say it.
- Either goes to `cad-change` `act: preview`. The person sees everything on the card before it happens.
- What is refused with "by hand" stays with the person: say what to change and by how much.
- One change at a time per detail. Afterwards read and compare again: a finding that was carried out is gone.

## Say

- Say that the comparison sees only what the section cuts at the marker, not the rest of the building.
- A finding the person leaves on purpose stays: offer to keep it as a note of the project, and look there before the next comparison.
$f_b2110904$, 'UTF8'), 5241, 'b211090483f4beaeae53a0b7e8d1a957cca087655976aac9a402b135d52ee7d9', true),
  ('scripts/adjust.js', convert_to($f_693d73a0$import { boxOf, stretches } from "/workspace/skills/detail-review/scripts/geometry.js";
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { changedInPlace, stretched } from "/workspace/skills/detail-review/scripts/variant.js";
import { matched } from "/workspace/skills/detail-model-match/scripts/match.js";
import { sampleModel } from "/workspace/skills/detail-model-match/scripts/sample-model.js";

const COMPOSITE = "Construction_CompositeName";
const PER_CARD = 500;
const FAR = 1500;
const TOUCHING = 2;
const LISTS = { Wall: ["elements_modify_walls", "wallsWithDetails"], Slab: ["elements_modify_slabs", "slabsWithDetails"], Roof: ["elements_modify_roofs", "roofsWithDetails"] };
const metres = (mm) => Math.round(mm * 100) / 100000;
const goes = (at, way, by) => [at[0] + way[0] * by, at[1] + way[1] * by];

export function findingOf(found, key) {
  const one = found.findings.find((other) => other.key === key);
  if (!one) throw new Error(`There is no finding ${key}. There are ${found.findings.map((other) => other.key).join(", ") || "none"}.`);
  return one;
}

const keysOf = (parts) => [...new Set(parts.map(({ key }) => key))];

/** What lies on a layer and has to go with it: every part that follows without a gap on a line from its middle. */
function beyond(detail, at, way) {
  const own = detail.parts.flatMap((part) => stretches([at, goes(at, way, FAR)], part).map(([from, to]) => ({ part, from, to }))).sort((a, b) => a.from - b.from);
  let reached = 0;
  const stack = [];
  for (const { part, from, to } of own) { if (from > reached + TOUCHING) break; stack.push(part); reached = Math.max(reached, to); }
  return stack;
}

/**
 * The detail brought in line with the model for one finding, as `stretched` gives it: with the parts that go along, and `opens`,
 * `overlaps` and `labelsToChange` to read before showing it. In the open model it goes through `detailChange`, for a DXF through `variantDxf`.
 */
export function detailAsModel(detail, found, key) {
  const { kind, own } = findingOf(found, key);
  if (kind === "axis") throw new Error("An axis drawn in the detail has to be moved by hand, with everything that is measured from it.");
  const { part, at, way, differs, low, high, still } = own;
  const along = [part, ...own.goesAlong.filter((one) => one.kind === kind).map((one) => one.part)];
  if (kind === "edge") return stretched(detail, { through: goes(at, way, Math.min(-1, differs - 1)), direction: way, by: differs, parts: keysOf([...along, ...along.flatMap((one) => (one === part ? beyond(detail, at, way) : []))]) });
  if (kind === "position") { const [left, down, right, up] = boxOf(part.corners); return stretched(detail, { through: goes(at, way, -Math.hypot(right - left, up - down) - 1), direction: way, by: differs, parts: [part.key] }); }
  if (own.layers) throw new Error(`The model has one layer where the detail draws ${own.layers.length} (${own.layers.join(", ")}). Ask which of them changes, and use stretched from detail-review.`);
  const back = still === "high" || (!still && Math.abs(low) > Math.abs(high));
  const direction = back ? way.map((value) => -value) : way;
  return stretched(detail, { through: at, direction, by: differs, parts: keysOf([part, ...beyond(detail, at, direction)]) });
}

/** The same as a change for cad-change. `texts` are new words for labels, by the `note` of `labelsToChange`. */
export const detailChange = (detail, result, { note, texts }) => changedInPlace(detail, result, { note, texts });

/** Every element of the model with the build-up a finding is about, since a thicker layer is rarely meant for one wall alone. */
export async function sameBuildUp(read, found, key) {
  const { element } = findingOf(found, key).own;
  if (!element.composite) return [element.guid];
  const guids = [];
  let pageToken;
  do {
    const answer = await read({ view: "call", name: "elements_get_details_of_elements", arguments: { filter: { types: [element.type] }, fields: ["elementId", "details"] }, ...(pageToken ? { pageToken } : {}) });
    guids.push(...answer.answer.detailsOfElements.filter(({ details }) => details?.structureType === "Composite" && details.compositeId?.guid.toUpperCase() === element.composite.guid).map(({ elementId }) => elementId.guid));
    pageToken = answer.nextPageToken;
  } while (pageToken);
  return [...new Set([element.guid, ...guids])];
}

function thickerComposite({ element, material, detail, model }, { name }) {
  const { raw, layers } = element.composite;
  const at = layers.map((layer, index) => ({ layer, index })).filter(({ layer }) => layer.name === material && Math.abs(layer.mm - model) < 1);
  if (at.length !== 1) throw new Error(`${raw.name} has ${at.length} layers of ${material} with ${model} mm. Say which one changes, and make the build-up as open-model describes.`);
  if (!name?.trim() || name === raw.name) throw new Error("The corrected build-up needs a name of its own: Archicad cannot take back a composite that was overwritten, so it comes as a new one.");
  return {
    name, useWith: raw.useWith,
    skins: raw.compositeSkins.map(({ compositeSkin: skin }, index) => ({ type: skin.isCore ? "Core" : skin.isFinish ? "Finish" : "Other", buildingMaterialId: skin.buildingMaterialId, framePen: skin.framePenIndex, thickness: index === at[0].index ? metres(detail) : skin.thickness })),
    separators: raw.compositeLines.map(({ compositeLine }) => ({ lineTypeId: compositeLine.lineId, linePen: compositeLine.linePenIndex })),
  };
}

/**
 * The change for cad-change that brings the model in line with the detail for one finding.
 * guids   the elements it is for: the one in the section, or those of `sameBuildUp`
 * name    the name of the corrected composite, where the element has one
 * note    one sentence in the person's language, shown on the card
 * `left` says what it cannot do.
 */
export function modelChange(found, key, { guids, name, note }) {
  const { kind, own } = findingOf(found, key);
  if (kind === "axis") throw new Error("An axis of the model is not moved for a detail. Bring the detail in line.");
  const { element, differs, detail, end } = own;
  const chosen = guids ?? [element.guid];
  const kept = chosen.slice(0, PER_CARD);
  const left = chosen.length > kept.length ? [{ why: "one card holds 500 elements, the rest comes with the next one", count: chosen.length - kept.length }] : [];
  const [command, list] = LISTS[element.type] ?? [];
  const byHand = (why) => new Error(`${element.type} ${element.id}: ${why} It has to be changed by hand.`);
  if (kind === "thickness") {
    if (own.layers) throw new Error(`The detail draws ${own.layers.length} layers where the model has one. Ask whether the model should get them, and make the build-up as open-model describes.`);
    if (element.composite) return { change: { steps: [{ command: "attributes_create_composites", params: { compositeDataArray: [thickerComposite(own, { name })] }, note }], sets: [{ property: COMPOSITE, value: name, guids: kept }] }, left };
    if (!command || element.details.structureType !== "Basic") throw byHand("its thickness does not come from a plain structure or a composite.");
    if (element.type === "Wall" && Math.abs(element.details.begThickness - element.details.endThickness) > 1e-4) throw byHand("its thickness changes along the wall.");
    return { change: { steps: [{ command, params: { [list]: kept.map((guid) => ({ elementId: { guid }, thickness: metres(detail) })) }, note }] }, left };
  }
  if (kind === "edge" && element.type === "Wall" && end === "up") {
    if (kept.length > 1) throw new Error("The height of a wall is changed for the wall in the section only.");
    const { relativeTopStory = 0, topOffset = 0, height } = element.details;
    const value = relativeTopStory ? { topOffset: metres(topOffset * 1000 - differs) } : { height: metres(height * 1000 - differs) };
    return { change: { steps: [{ command, params: { [list]: [{ elementId: { guid: element.guid }, ...value }] }, note }] }, left };
  }
  throw byHand(kind === "edge" ? "this edge follows from its outline or from what it joins." : "moving it changes everything that joins it.");
}

export default async function () {
  const read = sampleModel();
  const detail = await readDetail({ read, drawing: "D-04" });
  const found = await matched(read, detail);
  const [thin] = found.findings;
  const lower = found.findings.find(({ kind }) => kind === "edge");
  const result = detailAsModel(detail, found, thin.key);
  return { changed: result.changed, labelsToChange: result.labelsToChange, detail: detailChange(detail, detailAsModel(detail, found, lower.key), { note: "Lowers the parapet." }).change.steps.map(({ command }) => command), model: modelChange(found, thin.key, { name: "Roof 23", note: "Thicker insulation." }).change, wall: modelChange(found, lower.key, { note: "Higher parapet." }).change };
}
$f_693d73a0$, 'UTF8'), 8900, '693d73a09c3422bf5d488eb557a34e28250f566b5ef8a3143a9b21afd4c0a573', true),
  ('scripts/all.js', convert_to($f_b48b6b82$import { drawingsOf } from "/workspace/skills/detail-review/scripts/archicad.js";
import { readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { sampleShapes } from "/workspace/skills/detail-review/scripts/sample-detail.js";
import { listed, matched } from "/workspace/skills/detail-model-match/scripts/match.js";
import { remembered } from "/workspace/skills/detail-model-match/scripts/section.js";
import { sampleModel, sampleSolids } from "/workspace/skills/detail-model-match/scripts/sample-model.js";

const MOST_QUESTIONS = 45;
const FOR_ONE = 9;
const OUTDATED = /(?<!\p{L})(überholt|veraltet|verworfen|ungültig|alt|obsolete?|outdated|superseded|void|old|kopie|copy|archiv)(?!\p{L})/iu;
const PROPOSED = /(?<!\p{L})(varianten?|variants?|option(en|s)?|entwurf|draft|studie|study)(?!\p{L})/iu;
const titleOf = ({ number, name }) => `${number} ${name}`.trim();
const baseOf = (number) => number.trim().replace(/(\d)\s*[-._]?\s*[a-z]$/i, "$1").toLowerCase();

/** Which details count: an outdated one says so in its name, and of two with the same number only the person knows. */
export function sorted(drawings) {
  const [outdated, unsure, valid] = [[], [], []];
  for (const one of drawings) {
    const title = titleOf(one);
    if (OUTDATED.test(title)) outdated.push({ ...one, why: `named "${OUTDATED.exec(title)[0]}"` });
    else if (PROPOSED.test(title)) unsure.push({ ...one, why: `named "${PROPOSED.exec(title)[0]}"` });
    else valid.push(one);
  }
  const twins = new Map();
  for (const one of valid) if (one.number) twins.set(baseOf(one.number), [...(twins.get(baseOf(one.number)) ?? []), one]);
  for (const group of twins.values()) if (group.length > 1) for (const one of group) { valid.splice(valid.indexOf(one), 1); unsure.push({ ...one, why: `stands beside ${group.filter((other) => other !== one).map(titleOf).join(", ")}` }); }
  return { valid, unsure, outdated };
}

/**
 * Every detail of the open model against the model.
 * also     names, numbers or guids of details to compare although they look outdated or unsure
 * only     names, numbers or guids: compare just these
 * sections the section a detail was developed from, by the number or name of the detail, where no marker leads there
 * scale    10 for details at 1:10
 * `later` are details a run had no time for: run it again with `only`. `ask` are pairs where the person has to say which one counts.
 */
export async function matchAll(given, { also = [], only, sections = {}, scale = 10, most = MOST_QUESTIONS } = {}) {
  const read = remembered(given);
  const drawings = await drawingsOf(read, ["Detail"]);
  const means = (one) => (word) => [one.guid, one.number, one.name, titleOf(one)].some((own) => own && own.toLowerCase() === word.trim().toLowerCase());
  const { valid, unsure, outdated } = sorted(drawings);
  const wanted = only ? drawings.filter((one) => only.some(means(one))) : [...valid, ...[...unsure, ...outdated].filter((one) => also.some(means(one)))];
  const [differ, fit, notCompared, later] = [[], [], [], []];
  for (const one of wanted) {
    const before = read.used();
    if (before + FOR_ONE > most && differ.length + fit.length + notCompared.length) { later.push(titleOf(one)); continue; }
    try {
      const detail = await readDetail({ read, drawing: one.guid, scale });
      if (detail.drawings?.length > 1) { notCompared.push({ detail: titleOf(one), why: `the window holds ${detail.drawings.length} drawings: ask which one counts, and compare it with within`, drawings: detail.drawings }); continue; }
      const section = Object.entries(sections).find(([word]) => means(one)(word))?.[1];
      const found = listed(await matched(read, detail, { section }));
      (found.findings.length ? differ : fit).push({ detail: titleOf(one), ...found });
    } catch (error) { notCompared.push({ detail: titleOf(one), why: error.message }); }
  }
  const skipped = (list) => list.filter((one) => !wanted.includes(one)).map((one) => ({ detail: titleOf(one), why: one.why }));
  return { differ, fit: fit.map(({ detail, checked, laid, onlyInDetail, onlyInModel }) => ({ detail, checked, laid: laid.from, onlyInDetail: onlyInDetail.length, onlyInModel: onlyInModel.length })), notCompared, ...(only ? {} : { outdated: skipped(outdated), ask: skipped(unsure) }), later };
}

export default async function () {
  const solids = sampleSolids();
  const same = sampleShapes();
  const read = sampleModel({ solids, details: [["D-04", "Attika", same], ["D-05", "Attika alt", same], ["D-06", "Sockel", same], ["D-06b", "Sockel", same]] });
  const { differ, ...rest } = await matchAll(read);
  return { differ: differ.map(({ detail, findings }) => [detail, findings.length]), ...rest };
}
$f_b48b6b82$, 'UTF8'), 4727, 'b48b6b8278da270b830484d1c44700553bf65818c5d2baf49168c75de7ef763a', true),
  ('scripts/match.js', convert_to($f_80665a57$import { boxOf, distance, edgesOf, isInside, minus, nearestOn, round, roundPoint, stretches, unit } from "/workspace/skills/detail-review/scripts/geometry.js";
import { fits, readDetail } from "/workspace/skills/detail-review/scripts/detail.js";
import { mapShape } from "/workspace/skills/detail-review/scripts/variant.js";
import { modelAt } from "/workspace/skills/detail-model-match/scripts/section.js";
import { sampleModel } from "/workspace/skills/detail-model-match/scripts/sample-model.js";

const ROOM = 3;
const REACH = 800;
const CUT_OFF = 300;
const NEAR_AXIS = 6000;
const THIN = 20;
const MOST_WAYS = 6;
const RIVAL = 0.8;
const normal = (words) => (words ?? "").toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
const goes = (at, way, by) => [at[0] + way[0] * by, at[1] + way[1] * by];
const wayWord = ([x, y]) => (Math.abs(x) > Math.abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "up" : "down");
const level = ([x]) => Math.abs(x) > 0.99;

/** Names only tell two layers apart where the detail uses the names of the model, and not where a hatch is just called "ANSI31". */
const namesOf = (model) => { const known = new Set(model.parts.flatMap(({ fill, element }) => [fill, ...(element.composite?.layers ?? []).map(({ name }) => name)]).map(normal).filter(Boolean)); return (mine, theirs) => !theirs.fill || !known.has(normal(mine.fill)) || normal(mine.fill) === normal(theirs.fill); };

/** What a line through a point passes, in mm from that point. */
const along = (parts, at, way, reach) => parts.flatMap((part) => stretches([goes(at, way, -reach), goes(at, way, reach)], part).map(([from, to]) => ({ part, from: from - reach, to: to - reach }))).sort((a, b) => a.from - b.from);

/** A body without layers, as Archicad before 28 cuts a composite, taken apart by the layers of its composite. */
function layersIn(stretch, own) {
  const composite = stretch.part.element.composite;
  const whole = composite?.layers.reduce((sum, { mm }) => sum + mm, 0);
  if (stretch.part.fill || !whole || Math.abs(whole - (stretch.to - stretch.from)) > ROOM) return [stretch];
  const cut = (layers) => { let from = stretch.from; return layers.map(({ mm, name }, index) => { const one = { ...stretch, from, to: from + mm, material: name, layer: index }; from += mm; return one; }); };
  const [forward, backward] = [cut(composite.layers), cut([...composite.layers].reverse()).map((one) => ({ ...one, layer: composite.layers.length - 1 - one.layer }))];
  const apart = (layers) => own.reduce((sum, one) => sum + Math.min(...layers.map(({ from, to, material }) => Math.abs(from - one.from) + Math.abs(to - one.to) + (normal(material) === normal(one.part.fill) ? 0 : 5))), 0);
  return apart(forward) <= apart(backward) ? forward : backward;
}

const share = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from)) / (Math.max(a.to, b.to) - Math.min(a.from, b.from));
const covered = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from)) / (a.to - a.from);
const materialOf = (one) => one.material ?? one.part.fill;
const joined = (list) => (list.length && list.every((one, index) => !index || one.from - list[index - 1].to < ROOM) ? { from: list[0].from, to: list.at(-1).to, of: list } : null);
const equal = (a, b, room) => Math.abs(a.from - b.from) <= room && Math.abs(a.to - b.to) <= room;

/** Whether a layer has a counterpart of its own on the other side, so that it is no share of a thicker one. */
const ownPlace = (others, but) => (one) => others.some((other) => other !== but && Math.abs(other.from + other.to - one.from - one.to) < 120 && (normal(materialOf(one)) !== "" && normal(materialOf(one)) === normal(materialOf(other)) ? true : Math.abs(other.to - other.from - one.to + one.from) <= ROOM / 2));

/** One layer of the detail beside the model at one place. */
function besides(detail, model, part, at, way, room) {
  const own = along(detail.parts, at, way, REACH);
  const mine = own.find((one) => one.part === part && one.from <= 0.01 && one.to >= -0.01);
  if (!mine) return null;
  const theirs = along(model.parts, at, way, REACH).flatMap((one) => layersIn(one, own));
  const alike = (one) => normal(materialOf(one)) !== "" && normal(materialOf(one)) === normal(part.fill);
  const likeness = (drawn, one) => share(drawn, one) * (model.mayBe(drawn.part, { fill: materialOf(one) }) ? 1 : 0.4) + (normal(materialOf(one)) !== "" && normal(materialOf(one)) === normal(drawn.part.fill) ? 0.6 : 0);
  const scored = theirs.map((one) => ({ one, score: likeness(mine, one) })).filter(({ one, score }) => score > 0.2 || (alike(one) && Math.abs(one.from + one.to - mine.from - mine.to) < 120)).sort((a, b) => b.score - a.score);
  if (!scored.length) return { mine, own, theirs, found: null };
  const [{ one: found }] = scored;
  const nearer = own.find((one) => one !== mine && likeness(one, found) > scored[0].score);
  const drawnFiner = joined(own.filter((one) => covered(one, found) >= 0.5));
  const oneLayer = drawnFiner?.of.length > 1 && drawnFiner.of.includes(mine) && drawnFiner.of.every((one) => normal(one.part.fill) === normal(part.fill));
  if (nearer && share(mine, found) < 0.5 && !oneLayer) return { mine, own, theirs, found: null };
  const builtFiner = joined(theirs.filter((one) => covered(one, mine) >= 0.5));
  const inTheirs = ownPlace(theirs, found);
  const inOwn = ownPlace(own, mine);
  const drawnAsMore = drawnFiner?.of.length > 1 && (oneLayer || !drawnFiner.of.some((one) => one !== mine && inTheirs(one)));
  const builtAsMore = builtFiner?.of.length > 1 && !builtFiner.of.some((one) => one !== found && inOwn(one));
  if (equal(mine, found, room) || (alike(found) && Math.abs(found.to - found.from - mine.to + mine.from) <= room)) return { mine, own, theirs, found };
  if (drawnAsMore && (equal(drawnFiner, found, room) || share(mine, found) < 0.75)) return { mine: drawnFiner, own, theirs, found, layers: drawnFiner.of.map((one) => one.part.key) };
  if (builtAsMore && (equal(builtFiner, mine, room) || share(mine, found) < 0.75)) return { mine, own, theirs, found: { ...builtFiner, part: found.part, material: builtFiner.of.map(materialOf).join(" + ") } };
  return { mine, own, theirs, found };
}

const facing = (part, at) => { const near = edgesOf(part).map((side) => nearestOn(side, at)).sort((a, b) => distance(a, at) - distance(b, at))[0]; const way = unit(minus(near, at)); return way[0] < -0.01 || (Math.abs(way[0]) <= 0.01 && way[1] < 0) ? way.map((value) => -value) : way; };

function judged(beside, way, room) {
  const { mine, found } = beside;
  const [low, high] = [round(found.from - mine.from), round(found.to - mine.to)];
  const thicker = round(high - low);
  if (Math.abs(thicker) > room) return { kind: "thickness", differs: thicker, still: Math.abs(low) <= room ? "low" : Math.abs(high) <= room ? "high" : null, low, high };
  if (Math.abs(low) > room) return { kind: "position", differs: round((low + high) / 2), low, high };
  return { kind: "fits", differs: 0 };
}

/** Whether a layer only sits elsewhere because of thicker, thinner or missing layers between it and one that stands where it should. */
function pushed(detail, model, { part, at, way, differs }, room) {
  const own = along(detail.parts, at, way, REACH);
  const start = own.findIndex((one) => one.part === part && one.from <= 0.01 && one.to >= -0.01);
  return [-1, 1].some((step) => {
    let [by, last] = [0, null];
    for (let index = start + step; own[index]; index += step) {
      const middle = goes(at, way, (own[index].from + own[index].to) / 2);
      const beside = besides(detail, model, own[index].part, middle, way, room);
      const found = beside?.found && judged(beside, way, room);
      if (found && beside.layers && last === beside.found.part) continue;
      last = beside?.found?.part ?? null;
      if (!found) by += step * (own[index].to - own[index].from);
      else if (found.kind === "thickness") by -= step * found.differs;
      else if (found.kind === "fits") return Math.abs(by - differs) <= room;
      if (Math.abs(by - differs) <= room) return true;
    }
    return false;
  });
}

const labelOf = (part) => part.labels?.[0]?.text;
const said = (part) => (part.labels ?? []).map(({ named }) => named).find(Boolean) ?? null;

/** Which side to correct, only where the drawing itself gives a reason. */
function proposal({ kind, detail, model, part }) {
  const named = said(part);
  if (kind === "thickness" && named && fits({ mm: model }, named) && !fits({ mm: detail }, named)) return { side: "detail", why: `the label says ${named.mm} mm, as the model has it` };
  if (kind === "thickness" && named && fits({ mm: detail }, named)) return { side: "model", why: `the label says ${named.mm} mm, as it is drawn` };
  if (kind === "position") return { side: "detail", why: "the model holds the place, and the plans and sections are drawn from it" };
  if (kind === "edge") return { side: "detail", why: "the elevations and sections are drawn from the model, which has this edge elsewhere" };
  return { side: null, why: "nothing in the drawing says which one counts" };
}

function besideAxis(model, x, moved) {
  const near = model.axes.filter(({ square }) => square).map((axis) => ({ axis, away: Math.abs(x - axis.x) })).sort((a, b) => a.away - b.away)[0];
  return near && near.away <= NEAR_AXIS ? { name: near.axis.name, detail: round(near.away), model: round(Math.abs(x + moved - near.axis.x)) } : null;
}

function layerFindings(detail, model, room) {
  const [findings, onlyInDetail, onlyInModel, checked] = [[], [], new Map(), new Set()];
  for (const part of detail.parts) {
    let met = false;
    for (const { run, at } of part.thicknesses.filter((one, index) => index === 0 || one.run > one.mm).slice(0, 3)) {
      const way = facing(part, at);
      if (!way[0] && !way[1]) continue;
      const beside = [0, run / 4, -run / 4].map((by) => goes(at, [-way[1], way[0]], by)).filter((spot) => isInside(spot, part)).map((spot) => besides(detail, model, part, spot, way, room)).filter(Boolean);
      const seen = beside.filter(({ found }) => found).map((one) => ({ ...one, ...judged(one, way, room) }));
      if (!seen.length) continue;
      met = true;
      for (const { theirs, own } of beside) {
        const [first, last] = [Math.min(...own.map(({ from }) => from)), Math.max(...own.map(({ to }) => to))];
        for (const one of theirs) if (one.to - one.from >= THIN && one.from < last && one.to > first && !own.some((other) => share(one, other) > 0.2 || covered(one, other) > 0.5 || covered(other, one) > 0.5)) onlyInModel.set(one.part.element.guid + materialOf(one), { material: materialOf(one), mm: round(one.to - one.from), element: { guid: one.part.element.guid, type: one.part.element.type } });
      }
      const often = (one) => seen.filter((other) => other.kind === one.kind && Math.abs(other.differs - one.differs) <= room).length;
      const best = [...seen].sort((a, b) => often(b) - often(a))[0];
      for (const key of best.layers ?? [part.key]) checked.add(key);
      if (best.kind === "fits") continue;
      const { element } = best.found.part;
      findings.push({
        kind: best.kind, part, detail: round(best.mine.to - best.mine.from), model: round(best.found.to - best.found.from), differs: best.differs, at, way, low: best.low, high: best.high, still: best.still, element, material: materialOf(best.found), ...(best.layers ? { layers: best.layers } : {}),
        ...(level(way) ? { faces: [at[0] + way[0] * best.mine.from, at[0] + way[0] * best.mine.to] } : {})
      });
    }
    if (!met) onlyInDetail.push(part); else checked.add(part.key);
  }
  return { findings, onlyInDetail: onlyInDetail.filter(({ key }) => !checked.has(key)), onlyInModel: [...onlyInModel.values()], checked };
}

/** Ends of layers, such as the top of a parapet: near enough to be meant as the same end, and not where the drawing is just cut off. */
function endFindings(detail, model, checked, room) {
  const frame = model.host.frame ?? detail.box;
  const cutOff = (spot) => !!model.host.frame && [spot[0] - frame[0], frame[2] - spot[0], spot[1] - frame[1], frame[3] - spot[1]].some((away) => away <= room);
  const filled = (spot, but) => detail.parts.some((part) => part !== but && isInside(spot, part));
  return detail.parts.filter(({ key }) => checked.has(key)).flatMap((part) => part.thicknesses.slice(0, 2).flatMap(({ at }) => {
    const across = facing(part, at);
    const way = Math.abs(across[1]) > Math.abs(across[0]) ? [1, 0].map((value, axis) => (axis ? -across[0] : across[1]) * Math.sign(across[1])) : [0, 1].map((value, axis) => (axis ? across[0] : -across[1]) * Math.sign(across[0]));
    const reach = Math.max(REACH, distance([detail.box[0], detail.box[1]], [detail.box[2], detail.box[3]]));
    const mine = along([part], at, way, reach).find(({ from, to }) => from <= 0 && to >= 0);
    const beside = along(detail.parts, at, way, reach);
    const theirs = mine && along(model.parts, at, way, 2 * reach).flatMap((one) => layersIn(one, beside)).filter((one) => share(mine, one) > 0.3 && model.mayBe(part, { fill: materialOf(one) })).sort((a, b) => share(mine, b) - share(mine, a))[0];
    if (!theirs) return [];
    return [["from", -1], ["to", 1]].flatMap(([end, sign]) => {
      const by = round(theirs[end] - mine[end]);
      const spot = goes(at, way, mine[end]);
      if (Math.abs(by) <= room || Math.abs(by) > CUT_OFF || cutOff(spot) || (by * sign > 0 && filled(goes(spot, way, by / 2), part))) return [];
      return [{ kind: "edge", part, end: wayWord(way.map((value) => value * sign)), differs: round(by * sign), at: spot, way: way.map((value) => value * sign), element: theirs.part.element, material: materialOf(theirs), ...(level(way) ? { faces: [spot[0]] } : {}) }];
    });
  }));
}

/** Axes drawn in the detail, told by their name at the end of an upright line, against the axes of the model. */
function axisFindings(detail, model, room) {
  const upright = [...detail.lines, ...detail.leaders].filter(({ points }) => points && Math.abs(points[0][0] - points.at(-1)[0]) < 1 && Math.abs(points[0][1] - points.at(-1)[1]) > 200);
  return model.axes.flatMap((axis) => {
    const note = axis.name && detail.notes.find(({ text }) => text.trim() === axis.name);
    const middle = note && boxOf(note.box);
    const line = note && upright.map((one) => ({ x: one.points[0][0], away: Math.abs(one.points[0][0] - (middle[0] + middle[2]) / 2) })).filter(({ away }) => away < 3 * note.size).sort((a, b) => a.away - b.away)[0];
    if (!line) return [];
    return [{ axis: axis.name, differs: round(axis.x - line.x), at: [line.x, note.at[1]] }];
  }).map((one) => ({ ...one, fits: Math.abs(one.differs) <= room }));
}

const parallel = (one, other) => Math.abs(other.way[0] * one.way[0] + other.way[1] * one.way[1]) > 0.99;
const same = (one, other, room) => distance(one.way.map((value) => value * one.differs), other.way.map((value) => value * other.differs)) <= room;

/** Findings that are one and the same shift, such as all that lies on a thicker layer, are told once. */
function together(findings, room) {
  const rank = { thickness: 0, position: 2, edge: 1 };
  const kept = [];
  for (const one of [...findings].sort((a, b) => rank[a.kind] - rank[b.kind])) {
    const cause = kept.find((other) => other.kind === one.kind && (one.kind === "thickness" ? other.part === one.part && parallel(one, other) && Math.abs(other.differs - one.differs) <= room : same(one, other, room)));
    const twin = one.layers && kept.find(({ layers }) => layers?.join() === one.layers.join());
    if (twin) { if (!labelOf(twin.part) && labelOf(one.part)) twin.part = one.part; continue; }
    if (cause) cause.goesAlong.push(one); else kept.push({ ...one, goesAlong: [] });
  }
  return kept;
}

function compare(detail, plain, room) {
  const model = { ...plain, mayBe: namesOf(plain) };
  const { findings, onlyInDetail, onlyInModel, checked } = layerFindings(detail, model, room);
  const kept = together([...findings, ...endFindings(detail, model, checked, room)], room);
  const missing = [];
  for (const one of kept.filter((other) => other.kind === "position" && pushed(detail, model, other, room))) { const cause = kept.find((other) => other.kind === "thickness" && parallel(one, other)); (cause?.goesAlong ?? missing).push(one, ...one.goesAlong); kept.splice(kept.indexOf(one), 1); }
  return { kept, missing, onlyInDetail, onlyInModel, checked, drawnAxes: axisFindings(detail, model, room) };
}

/** How many mm of faces of the same material lie on each other: what tells the true place from one where only a few edges happen to meet. */
function shared(detail, model) {
  const sides = (part) => edgesOf(part).flatMap(([a, b]) => [0, 1].filter((axis) => Math.abs(a[axis] - b[axis]) < 0.5).map((axis) => ({ axis, at: a[axis], from: Math.min(a[1 - axis], b[1 - axis]), to: Math.max(a[1 - axis], b[1 - axis]) })));
  const mayBe = namesOf(model);
  const theirs = model.parts.map((part) => ({ fill: part.fill, sides: sides(part) }));
  return detail.parts.reduce((sum, part) => sum + sides(part).reduce((own, side) => own + Math.max(0, ...theirs.filter((other) => mayBe(part, other)).flatMap((other) => other.sides).filter((one) => one.axis === side.axis && Math.abs(one.at - side.at) <= ROOM).map((one) => Math.min(one.to, side.to) - Math.max(one.from, side.from))), 0), 0);
}

/** Ways to lay a moved detail on the model: faces of the same material vote, those across and those along on their own. */
function shifts(detail, model) {
  const mayBe = namesOf(model);
  const faces = (part, axis) => edgesOf(part).filter(([a, b]) => Math.abs(a[axis] - b[axis]) < 0.5 && Math.abs(a[1 - axis] - b[1 - axis]) > THIN).map(([a]) => a[axis]);
  const [across, up] = [0, 1].map((axis) => {
    const votes = new Map();
    for (const mine of detail.parts) for (const other of model.parts) {
      if (!mayBe(mine, other)) continue;
      for (const a of new Set(faces(mine, axis))) for (const b of new Set(faces(other, axis))) { const by = Math.round((a - b) / ROOM) * ROOM; votes.set(by, [...(votes.get(by) ?? []), a - b]); }
    }
    return [...votes.values()].sort((a, b) => b.length - a.length).slice(0, MOST_WAYS).map((all) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)]);
  });
  return across.flatMap((x) => up.map((y) => ({ by: [x, y], from: "faces" })));
}

const shifted = (model, by) => ({ ...model, host: { ...model.host, frame: model.host.frame?.map((value, side) => value + by[side % 2]) ?? null }, parts: model.parts.map((part) => ({ ...mapShape(part, ([x, y]) => [x + by[0], y + by[1]]), element: part.element })), axes: model.axes.map((axis) => ({ ...axis, x: axis.x + by[0] })) });

/**
 * Where a 2D detail and the model it was cut out of no longer agree, in mm.
 * detail   from `readDetail` in detail-review
 * model    from `modelAt`
 * match    [place in the detail, the same place in the model section] in mm, where the detail was moved in its window
 * Each finding: thickness (a layer), position (a layer elsewhere), edge (the end of a layer), axis (an axis drawn elsewhere).
 */
export function deviations(detail, model, { match, room = ROOM } = {}) {
  const ways = match ? [{ by: minus(match[0], match[1]), from: "given" }] : [{ by: [0, 0], from: "same coordinates" }];
  const at = (one) => { const moved = shifted(model, one.by); const result = compare(detail, moved, room); return { ...one, moved, result }; };
  let best = at(ways[0]);
  let orElse = [];
  if (!match && best.result.checked.size < 0.5 * detail.parts.length) {
    const ranked = shifts(detail, model).map((one) => ({ ...one, meet: shared(detail, shifted(model, one.by)) })).sort((a, b) => b.meet - a.meet).slice(0, MOST_WAYS).map(at)
      .filter(({ result }) => result.checked.size >= Math.max(3, 0.5 * detail.parts.length)).map((one) => ({ ...one, rank: one.meet * (one.result.checked.size - one.result.kept.length / 2) })).sort((a, b) => b.rank - a.rank);
    if (ranked.length) { best = ranked[0]; orElse = ranked.slice(1).filter(({ rank }) => rank >= RIVAL * best.rank).map(({ by }) => roundPoint(by)); }
  }
  if (!best.result.checked.size) throw new Error("The detail and the model do not lie on each other: no layer meets one of the model. The detail was moved in its window, or it shows another place. Look at both and give match: [place in the detail, the same place in the section] in mm.");
  const { kept, missing, onlyInDetail, onlyInModel, checked, drawnAxes } = best.result;
  const tell = ({ part, element, material, at: spot, way, kind, differs, end, detail: drawn, model: built, layers }) => ({
    kind, part: part.key, ...(labelOf(part) ? { label: labelOf(part) } : {}), ...(part.fill ? { drawnAs: part.fill } : {}), ...(layers ? { layers } : {}), ...(kind === "thickness" ? { detail: drawn, model: built } : {}), ...(end ? { end } : {}), differs,
    ...(kind === "position" ? { way: wayWord(way.map((value) => value * Math.sign(differs))) } : {}), at: roundPoint(spot), element: { guid: element.guid, type: element.type, id: element.id }, ...(material ? { material } : {}), ...(element.composite ? { composite: element.composite.name } : {}),
  });
  const list = [
    ...drawnAxes.filter((one) => !one.fits).map(({ axis, differs, at: spot }) => ({ kind: "axis", axis, differs, way: differs > 0 ? "right" : "left", at: roundPoint(spot), propose: { side: "detail", why: "the axis stands in the model" }, own: null })),
    ...kept.map((one) => {
      const face = one.faces && (one.kind === "edge" ? [one.faces[0], one.differs * Math.sign(one.way[0])] : Math.abs(one.high) >= Math.abs(one.low) ? [one.faces[1], one.high * Math.sign(one.way[0])] : [one.faces[0], one.low * Math.sign(one.way[0])]);
      const axis = face && besideAxis(best.moved, ...face);
      return { ...tell(one), ...(axis ? { axis } : {}), ...(one.goesAlong.length ? { goesAlong: one.goesAlong.map(({ part, kind, end }) => ({ part: part.key, ...(labelOf(part) ? { label: labelOf(part) } : {}), kind, ...(end ? { end } : {}) })) } : {}), propose: proposal(one), own: one };
    }),
  ].map((one, index) => ({ key: `D${index + 1}`, ...one }));
  return {
    laid: { by: roundPoint(best.by), from: best.from, ...(orElse.length ? { orElse } : {}) }, room, findings: list, checked: { layers: checked.size, of: detail.parts.length, axes: drawnAxes.map(({ axis }) => axis), ...(model.axesRead ? {} : { axesNotRead: true }), axesNear: best.moved.axes.filter(({ x }) => x >= detail.box[0] - NEAR_AXIS && x <= detail.box[2] + NEAR_AXIS).map(({ name }) => name) },
    onlyInDetail: onlyInDetail.map((part) => ({ part: part.key, ...(labelOf(part) ? { label: labelOf(part) } : {}), mm: part.thicknesses[0]?.mm ?? null })), ...(missing.length ? { shiftedByThem: missing.map(({ part, differs, way }) => ({ part: part.key, ...(labelOf(part) ? { label: labelOf(part) } : {}), differs: Math.abs(differs), way: wayWord(way.map((value) => value * Math.sign(differs))) })) } : {}), onlyInModel,
  };
}

/**
 * A detail of the open model against the place it was cut out of: `detail` for what follows, and `found` as `deviations` gives it.
 * A detail that lies elsewhere than its marker says is looked for along the whole section.
 */
export async function matched(read, detail, { section, match, room } = {}) {
  const against = async (whole) => deviations(detail, await modelAt(read, detail.window, { section, whole }), { match, room });
  try { return await against(false); } catch (error) { if (section || match) throw error; return against(true).catch(() => { throw error; }); }
}

/** The findings short enough to read and to list for the person. */
export const listed = ({ findings, ...rest }) => ({ ...rest, findings: findings.map(({ own, ...one }) => one) });

export default async function () {
  const read = sampleModel();
  const detail = await readDetail({ read, drawing: "D-04" });
  return listed(await matched(read, detail));
}
$f_80665a57$, 'UTF8'), 23914, '80665a570f3ed1bc998b38c7849781b1207304a2ebad4e99d827b5bc760e1a75', true),
  ('scripts/sample-model.js', convert_to($f_4ebe8e99$import { sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";
import { sampleShapes } from "/workspace/skills/detail-review/scripts/sample-detail.js";

const guidOf = (kind, index) => `${kind}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const MATERIALS = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal"];
const box = (left, low, right, high) => [[left, low], [right, low], [right, high], [left, high]];

/** What the model has where the sample parapet was cut out, in mm: 16 cm roof insulation instead of 18, a parapet 5 cm lower. */
export const sampleSolids = () => [
  { type: "Slab", id: "D-1", material: "Concrete", corners: box(-4000, 0, 2000, 220) },
  { type: "Wall", id: "W-1", material: "Concrete", corners: box(1800, 220, 2000, 750) },
  { type: "Wall", id: "W-2", material: "Concrete", corners: box(1800, -2500, 2000, 0) },
  { type: "Slab", id: "D-2", layers: [["Gravel", 50], ["Insulation", 160]], corners: box(-4000, 220, 1800, 430) },
  { type: "Wall", id: "W-3", material: "Insulation", corners: box(2000, -2500, 2160, 750) },
];

const slices = ({ layers, corners }) => { let top = corners[2][1]; return layers.map(([material, mm]) => { top -= mm; return { material, corners: box(corners[0][0], top, corners[1][0], top + mm) }; }); };

/**
 * An Archicad with the sample parapet as a detail, cut out of a section along the x axis of the plan, for trying a script without a model.
 * details   the windows: [number, name, shapes]
 * modern    false answers as Archicad before 28 does: a composite is one body without a material
 */
export function sampleModel({ solids = sampleSolids(), details = [["D-04", "Attika", sampleShapes()]], axes = [["A", 1900]], modern = true, marked = true } = {}) {
  const windows = details.map(([number, name, shapes], index) => ({ number, name, guid: guidOf("d", index), read: sampleArchicad({ shapes, names: [[number, name]], materials: MATERIALS }), marker: guidOf("f", index) }));
  const [section, line] = [guidOf("9", 2), guidOf("9", 3)];
  const small = ([x, y]) => ({ x: x / 1000, y: y / 1000 });
  const material = (name) => ({ guid: guidOf("b", MATERIALS.indexOf(name)) });
  const elements = solids.map((one, index) => ({ ...one, guid: guidOf("c", index), composite: one.layers ? guidOf("8", index) : null }));
  const place = new Map(windows.flatMap((one) => [[one.guid, one]]));
  const detailOf = (guid) => {
    const solid = elements.find((one) => one.guid === guid);
    if (solid) {
      const high = (solid.corners[2][1] - solid.corners[0][1]) / 1000;
      const wide = (solid.corners[1][0] - solid.corners[0][0]) / 1000;
      const built = solid.composite ? { structureType: "Composite", compositeId: { guid: solid.composite } } : { structureType: "Basic", buildingMaterialId: material(solid.material) };
      return { elementId: { guid }, type: solid.type, id: solid.id, floorIndex: 0, details: { ...built, zCoordinate: solid.corners[0][1] / 1000, ...(solid.type === "Wall" ? { geometryType: "Straight", height: high, begThickness: wide, endThickness: wide, relativeTopStory: 0, topOffset: 0 } : { thickness: high }) } };
    }
    const own = windows.find(({ marker }) => marker === guid);
    if (own) return { elementId: { guid }, type: "Detail", id: "", floorIndex: 0, details: { detailName: own.name, detailIdStr: own.number, clipPolygon: box(-100, -350, 2300, 950).map(small), linkData: { sourceMarker: true } } };
    return guid === line ? { elementId: { guid }, type: "CutPlane", id: "", floorIndex: 0, details: { name: "Section", idStr: "A", mainCoordinates: [{ x: 10, y: 5 }, { x: 20, y: 5 }], depthCoordinates: [] } } : null;
  };
  const answers = {
    navigator_get_databases: ({ types }) => ({ databases: [
      { type: "Section", databaseId: { guid: section }, name: "Section", referenceId: "A" },
      ...windows.map(({ guid, name, number }) => ({ type: "Detail", databaseId: { guid }, name, referenceId: number })),
    ].filter(({ type }) => types.includes(type)) }),
    elements_get_elements_by_criteria: ({ types: [elementType], databases }) => ({ elements: (elementType === "Detail" && marked && databases.some(({ databaseId }) => databaseId.guid === section) ? windows.map(({ marker }) => marker) : elementType === "CutPlane" ? [line] : elements.filter(({ type }) => type === elementType).map(({ guid }) => guid)).map((guid) => ({ elementId: { guid } })) }),
    app_get_containing_databases: ({ elements: asked }) => ({ databases: asked.map(() => ({ databaseId: { guid: section }, windowType: "Section", name: "Section" })) }),
    navigator_get_sections_and_elevations_details: () => ({ detailsOfElements: [{ name: "Section", id: "A", databaseId: { guid: section } }] }),
    elements_get_grid_elements: () => ({ gridElements: axes.map(([name, x], index) => ({ elementId: { guid: guidOf("7", index) }, begCoordinate: { x: 10 + x / 1000, y: 0 }, endCoordinate: { x: 10 + x / 1000, y: 12 }, parameters: [{ name: "MarkerText", displayName: "Marker text", type: "String", value: name }] })) }),
    elements_get_cut_polygons_of_elements: ({ elements: asked }) => ({ cutPolygons: asked.map(({ elementId }) => {
      const solid = elements.find(({ guid }) => guid === elementId.guid);
      const bodies = !solid ? [] : solid.layers && modern ? slices(solid) : [solid];
      return { bodies: bodies.map(({ material: name, corners }, bodyIndex) => ({ bodyIndex, ...(modern ? { buildingMaterialName: name } : {}), area: 1, polygons: [{ polygonOutline: corners.map(small), holes: [] }] })) };
    }) }),
    attributes_get_composite_attributes: ({ attributeIds }) => ({ attributes: attributeIds.map(({ attributeId }) => {
      const { layers } = elements.find(({ composite }) => composite === attributeId.guid.toLowerCase());
      return { compositeAttribute: { attributeId, name: "Roof 21", totalThickness: layers.reduce((sum, [, mm]) => sum + mm, 0) / 1000, useWith: ["Slab"], compositeSkins: layers.map(([name, mm]) => ({ compositeSkin: { buildingMaterialId: { attributeId: material(name) }, framePenIndex: 5, thickness: mm / 1000, isCore: name === "Insulation", isFinish: false } })), compositeLines: Array.from({ length: layers.length + 1 }, () => ({ compositeLine: { linePenIndex: 3, lineId: { attributeId: { guid: guidOf("6", 1) } } } })) } };
    }) }),
    project_get_stories: () => ({ stories: [{ index: 0, level: 0, name: "Roof" }] }),
  };
  return async (input) => {
    const { name, arguments: args } = input;
    const window = args.databases?.length === 1 && place.get(args.databases[0].databaseId.guid);
    if (name === "elements_get_all_elements") {
      if (!window) return { answer: { elements: elements.map(({ guid }) => ({ elementId: { guid } })) } };
      const { answer } = await window.read(input);
      return { answer: { elements: answer.elements.map(({ elementId }) => ({ elementId: { guid: `${windows.indexOf(window)}${elementId.guid.slice(1)}` } })) } };
    }
    if (name === "elements_get_details_of_elements") {
      const own = (args.elements ?? elements.filter(({ type }) => args.filter.types.includes(type)).map(({ guid }) => ({ elementId: { guid } }))).map(({ elementId }) => ({ elementId, known: detailOf(elementId.guid) }));
      return { answer: { detailsOfElements: await Promise.all(own.map(async ({ elementId, known }) => {
        if (known) return known;
        const inner = `e${elementId.guid.slice(1)}`;
        const [found] = (await windows[Number(elementId.guid[0])].read({ name, arguments: { elements: [{ elementId: { guid: inner } }] } })).answer.detailsOfElements;
        return { ...found, elementId };
      })) } };
    }
    if (name === "attributes_get_attributes_by_type") return windows[0].read(input);
    if (!answers[name]) throw new Error(`The sample does not answer ${name}.`);
    return { answer: answers[name](args) };
  };
}

export default async function () {
  const read = sampleModel();
  return (await read({ view: "call", name: "navigator_get_databases", arguments: { types: ["Detail", "Section"] } })).answer.databases.map(({ type, name }) => [type, name]);
}
$f_4ebe8e99$, 'UTF8'), 8094, '4ebe8e9950e66b3ff428813a1c80413b165ddef07993132b0f5df916906c6864', true),
  ('scripts/section.js', convert_to($f_0993a7cb$import { boxOf, cross, dot, minus, round, unit } from "/workspace/skills/detail-review/scripts/geometry.js";
import { drawingNamed, drawingsOf, named } from "/workspace/skills/detail-review/scripts/archicad.js";
import { assembled } from "/workspace/skills/detail-review/scripts/detail.js";
import { sampleModel } from "/workspace/skills/detail-model-match/scripts/sample-model.js";

const MILLIMETRES = 1000;
const BATCH = 500;
const BESIDE = 500;
const CUT_ABOVE_FLOOR = 1.1;
const PLAN_KINDS = ["Wall", "Column", "Beam", "Slab", "CurtainWall", "Shell", "Morph", "Object"];
const FLOOR_PLAN = { type: "FloorPlan", guid: "D5D16DD4-093F-4674-895D-410D634D8C7E", number: "", name: "" };
const ids = (guids) => guids.map((guid) => ({ elementId: { guid } }));
const inside = (guid) => [{ databaseId: { guid } }];

/** The same question is asked once. `used()` counts what went to Archicad, since a run may only ask so often. */
export function remembered(read) {
  const known = new Map();
  let used = 0;
  const ask = (input) => {
    const key = JSON.stringify(input);
    if (!known.has(key)) { used += 1; known.set(key, read(input)); }
    return known.get(key);
  };
  return Object.assign(ask, { used: () => used });
}

async function whole(read, name, args, list) {
  const found = [];
  let pageToken;
  do {
    const answer = await read({ view: "call", name, arguments: args, ...(pageToken ? { pageToken } : {}) });
    found.push(...(answer.answer[list] ?? []));
    pageToken = answer.nextPageToken;
  } while (pageToken);
  return found;
}

async function inBatches(guids, asked) {
  const found = [];
  for (let from = 0; from < guids.length; from += BATCH) found.push(...await asked(guids.slice(from, from + BATCH)));
  return found;
}

export const detailsOf = (read, guids, fields = ["elementId", "type", "id", "floorIndex", "details"]) => inBatches(guids, (own) => whole(read, "elements_get_details_of_elements", { elements: ids(own), fields, readFromOtherDatabases: true }, "detailsOfElements"));
const ofKind = async (read, types, guids) => (await whole(read, "elements_get_elements_by_criteria", { types: [types].flat(), databases: guids.map((guid) => ({ databaseId: { guid } })) }, "elements")).map(({ elementId }) => elementId.guid);

/** Where a detail was cut out: the section, elevation or plan its marker stands in, with the frame of the marker in mm. Null where no marker leads to it. */
export async function hostOf(read, window) {
  if (window.type !== "Detail" && window.type !== "Worksheet") return { ...window, frame: null };
  const places = [...await drawingsOf(read, ["Section", "Elevation"]), FLOOR_PLAN];
  const guids = await ofKind(read, window.type, places.map(({ guid }) => guid));
  if (!guids.length) return null;
  const markers = (await detailsOf(read, guids)).filter(({ details }) => details && (details.detailIdStr ?? "") === window.number && details.detailName === window.name);
  const [marker] = [...markers].sort((a, b) => Number(b.details.linkData?.sourceMarker ?? false) - Number(a.details.linkData?.sourceMarker ?? false));
  if (!marker) return null;
  const [{ databaseId }] = await whole(read, "app_get_containing_databases", { elements: ids([marker.elementId.guid]) }, "databases");
  const host = places.find(({ guid }) => guid.toUpperCase() === databaseId?.guid.toUpperCase());
  const clip = (marker.details.clipPolygon ?? []).map(({ x, y }) => [x * MILLIMETRES, y * MILLIMETRES]);
  return host ? { ...host, floorIndex: marker.floorIndex, frame: clip.length > 2 ? boxOf(clip) : null } : null;
}

/** The planes a section consists of: one for a straight line, several for a staggered one. `from` and `to` are mm along the section. */
async function planesOf(read, host) {
  if (host.type === FLOOR_PLAN.type) {
    const [{ stories }] = [(await read({ view: "call", name: "project_get_stories", arguments: {} })).answer];
    const story = stories.find(({ index }) => index === host.floorIndex) ?? stories[0];
    const z = story.level + CUT_ABOVE_FLOOR;
    return { plan: true, planes: [{ from: -Infinity, to: Infinity, cutPlane: { basePoint: { x: 0, y: 0, z }, axisX: { x: 1, y: 0, z: 0 }, axisY: { x: 0, y: 1, z: 0 }, axisZ: { x: 0, y: 0, z: 1 } } }] };
  }
  const guids = [...await ofKind(read, "CutPlane", [FLOOR_PLAN.guid]), ...(host.type === "Section" ? [] : await ofKind(read, "Elevation", [FLOOR_PLAN.guid]))];
  if (!guids.length) throw new Error("The model has no section line that can be read.");
  const described = await whole(read, "navigator_get_sections_and_elevations_details", { elements: ids(guids) }, "detailsOfElements");
  const at = described.findIndex((one) => one.databaseId?.guid.toUpperCase() === host.guid.toUpperCase());
  const drawn = at < 0 ? null : (await detailsOf(read, [guids[at]]))[0].details;
  const line = drawn?.mainCoordinates?.map(({ x, y }) => [x, y]);
  if (!line || line.length < 2) throw new Error(`The line of the section ${`${host.number} ${host.name}`.trim()} cannot be read.`);
  const looks = drawn.viewDirection;
  if (looks && cross(minus(line[1], line[0]), [looks.x, looks.y]) < 0) line.reverse();
  const way = unit(minus(line[1], line[0]));
  const along = (point) => dot(minus(point, line[0]), way) * MILLIMETRES;
  const planes = line.flatMap((point, index) => {
    if (index % 2 || !line[index + 1]) return [];
    const [from, to] = [along(point), along(line[index + 1])];
    const start = [point[0] - (way[0] * from) / MILLIMETRES, point[1] - (way[1] * from) / MILLIMETRES];
    return [{ from: Math.min(from, to), to: Math.max(from, to), cutPlane: { basePoint: { x: start[0], y: start[1], z: 0 }, axisX: { x: way[0], y: way[1], z: 0 }, axisY: { x: 0, y: 0, z: 1 }, axisZ: { x: way[1], y: -way[0], z: 0 } } }];
  });
  return { line, way, planes };
}

/** The axes that cross a straight section, with their name and their place in mm along it. */
export async function axesOf(read, { line, way }) {
  if (!line) return null;
  const answer = await read({ view: "call", name: "elements_get_grid_elements", arguments: { includeParameters: true } }).catch(() => null);
  return answer && (answer.answer.gridElements ?? []).flatMap(({ elementId, begCoordinate: a, endCoordinate: b, parameters = [] }) => {
    const [begin, end] = [[a.x, a.y], [b.x, b.y]];
    const own = unit(minus(end, begin));
    const slant = cross(way, own);
    if (Math.abs(slant) < 0.2) return [];
    const x = cross(minus(begin, line[0]), own) / slant;
    const words = parameters.filter(({ name, displayName, value }) => typeof value === "string" && /^\S{1,5}$/.test(value.trim()) && /text|name|bezeichn|marker|achs|axis/i.test(`${name} ${displayName}`));
    return [{ name: words[0]?.value.trim() ?? null, guid: elementId.guid, x: round(x * MILLIMETRES), square: Math.abs(slant) > 0.999 }];
  }).sort((a, b) => a.x - b.x);
}

/** The composites with their layers from the outside in, in mm, by GUID. */
export async function compositesOf(read, guids) {
  if (!guids.length) return new Map();
  const { attributes } = (await read({ view: "call", name: "attributes_get_composite_attributes", arguments: { attributeIds: guids.map((guid) => ({ attributeId: { guid } })) } })).answer;
  return new Map(attributes.flatMap(({ compositeAttribute: one }) => (one ? [[one.attributeId.guid.toUpperCase(), { name: one.name, raw: one, layers: one.compositeSkins.map(({ compositeSkin: skin }) => ({ mm: round(skin.thickness * MILLIMETRES, 2), material: skin.buildingMaterialId.attributeId?.guid.toUpperCase() ?? skin.buildingMaterialId.guid?.toUpperCase() })) }]] : [])));
}

const outline = (points) => points.map(({ x, y }) => [x * MILLIMETRES, y * MILLIMETRES]).filter((point, index, all) => index === 0 || Math.hypot(...minus(point, all[index - 1])) > 0.01).filter((point, index, all) => index === 0 || index < all.length - 1 || Math.hypot(...minus(point, all[0])) > 0.01);

/**
 * What the model shows where a detail was cut out, as a detail of its own in mm, with the axes that cross there.
 * window    the `window` of the detail
 * section   the name of the section it was developed from, only where no marker leads there
 * whole     true takes the whole section, not only what lies around the marker
 */
export async function modelAt(read, window, { section, whole: everything = false } = {}) {
  const host = section ? { ...await drawingNamed(read, section, ["Section", "Elevation"]), frame: null } : await hostOf(read, window);
  if (!host) throw new Error(`No marker leads to ${`${window.number} ${window.name}`.trim()}, so it is not known where in the model it lies. Ask from which section it was developed, and give its name as section.`);
  const { plan, planes, ...line } = await planesOf(read, host);
  const candidates = plan ? await ofKind(read, PLAN_KINDS, [host.guid]) : (await whole(read, "elements_get_all_elements", { databases: inside(host.guid) }, "elements")).map(({ elementId }) => elementId.guid);
  if (!candidates.length) throw new Error(`The section ${host.name} shows no elements.`);
  const near = host.frame && !everything ? [host.frame[0] - BESIDE, host.frame[1] - BESIDE, host.frame[2] + BESIDE, host.frame[3] + BESIDE] : null;
  const pieces = [];
  for (const { cutPlane, from, to } of planes) {
    if (near && (near[2] < from || near[0] > to) && planes.length > 1) continue;
    const cut = await inBatches(candidates, (own) => whole(read, "elements_get_cut_polygons_of_elements", { elements: ids(own), cutPlane }, "cutPolygons"));
    cut.forEach(({ bodies = [] }, index) => bodies.forEach(({ bodyIndex, buildingMaterialName, polygons }) => polygons.forEach(({ polygonOutline, holes = [] }, part) => {
      const corners = outline(polygonOutline);
      if (corners.length < 3) return;
      const [left, low, right, high] = boxOf(corners);
      if (planes.length > 1 && (right < from || left > to)) return;
      if (near && (right < near[0] || left > near[2] || high < near[1] || low > near[3])) return;
      pieces.push({ guid: candidates[index], id: `${candidates[index]}/${bodyIndex}/${part}`, corners, holes: holes.map((hole) => outline(hole.polygonOutline ?? hole.polygonCoordinates)), fill: buildingMaterialName ?? "" });
    })));
  }
  if (!pieces.length) throw new Error(`Nothing of the model is cut where the marker of ${`${window.number} ${window.name}`.trim()} stands in ${host.name}.`);
  const known = new Map((await detailsOf(read, [...new Set(pieces.map(({ guid }) => guid))])).map((one) => [one.elementId.guid, one]));
  const layered = (guid) => (known.get(guid).details?.structureType === "Composite" ? named(known.get(guid).details.compositeId)?.toUpperCase() : undefined);
  const composites = await compositesOf(read, [...new Set(pieces.map(({ guid }) => layered(guid)).filter(Boolean))]);
  const { attributes } = (await read({ view: "call", name: "attributes_get_attributes_by_type", arguments: { attributeType: "BuildingMaterial" } })).answer;
  const materials = new Map(attributes.map(({ attributeId, name }) => [attributeId.guid.toUpperCase(), name]));
  const shapes = pieces.map(({ guid, ...one }) => {
    const { type, id, details } = known.get(guid);
    const composite = layered(guid);
    return { ...one, layer: type, fill: one.fill || (composite ? "" : materials.get(named(details?.buildingMaterialId)?.toUpperCase()) ?? ""), element: { guid, type, id, details, ...(composite ? { composite: { guid: composite, ...composites.get(composite) } } : {}) } };
  });
  for (const { element } of shapes) for (const layer of element.composite?.layers ?? []) layer.name ??= materials.get(layer.material) ?? "";
  const axes = await axesOf(read, line);
  return { ...assembled({ shapes, unread: {}, skipped: 0, millimetres: MILLIMETRES, unitFrom: "file", window: { ...host, scale: 1 } }), host: everything ? { ...host, frame: null } : host, axes: axes ?? [], axesRead: axes !== null };
}

export default async function () {
  const read = remembered(sampleModel());
  const model = await modelAt(read, { type: "Detail", number: "D-04", name: "Attika" });
  return { host: model.host.name, axes: model.axes, layers: model.parts.map(({ layer, fill, thicknesses }) => [layer, fill, thicknesses[0].mm]), asked: read.used() };
}
$f_0993a7cb$, 'UTF8'), 12191, '0993a7cb45d89ad8efcc5fa5fdb77c21659d758cd1575b2839e200c295109173', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'detail-model-match'
  AND "platform_skills"."revision" = 'b381c0569f825fa1a7ba14ca5e6ca9d7c324fd91183e9ea335b223a8b337d980'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'detail-model-match' AND "created_by" = 'migration' AND "revision" = 'b381c0569f825fa1a7ba14ca5e6ca9d7c324fd91183e9ea335b223a8b337d980'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

-- 0420: the platform skill programme-rooms learns from a finished model how the office
-- builds a kind of room, and draws every room of a room programme side by side with it.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- programme-rooms: 5 files, revision e548df6afa616ea9cc0d57975050b5f1db66d22b9175186e0501e79ed3e7d2ff
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'programme-rooms',
  $s_f2bbbd35$Drawing the rooms of a room programme (Raumprogramm) into the model open in Archicad, all at once and to their areas? Or learning from an old project how this office builds a kind of room, its walls, windows and doors.$s_f2bbbd35$,
  $s_27fc01ac$# A room programme becomes rooms in Archicad

Before a design starts, somebody draws every room of the programme to its area, one by one, with the walls and windows the office always uses. This draws them all in one step, side by side in rows by group, for the architect to take up and arrange. **It does not arrange a floor plan**, and never say it did. Read `open-model` too: it says how a change to the model is proposed.

`read` in the scripts takes the input of cad-read beside the project id:

```js
// In ARCHOS's own chat
import tools from "agent-tools"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
const propose = async (input) => {
  const { text } = await tools.call_operation({ name: "cad-change", input: { id: "<project id>", ...input } })
  return { id: /Change ([0-9a-f-]{36}),/i.exec(text)?.[1] } // a proposal answers in text only
}
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`, and `propose` is `(input) => tools.cad_change({ id: "<project id>", ...input })`.

## 1. How this office builds

Look first among the skills of the office and of the project for its recipes. Without one, ask the person to open a finished project of the kind they now plan, and read it with [`scripts/office-recipes.js`](scripts/office-recipes.js):

```js
import { officeRecipes } from "/workspace/skills/programme-rooms/scripts/office-recipes.js"
export default async () => officeRecipes(read)
```

- Each kind of room comes with its usual measures, walls, windows, door and zone, by name. `seen` is how many such rooms there are, `inRooms` in how many of them the component stands. One room is no habit: say so.
- `kinds: { "Class 1a": "Classroom" }` puts names together that mean one kind.
- `openings` without a window or a door means none was found in the walls of such rooms. Say so and ask, instead of drawing a room nobody can enter.
- Show the kinds the person needs now in a short table and **have them confirm or correct it once**. Then offer to keep the recipes as a skill of the office, the JSON as a file in it. They hold names only, so they serve in the next project too.
- Where the office draws with favorites, `{ favorite: "…" }` in place of the build-up is better: a favorite brings its layer, surfaces and settings.

## 2. The rooms

`confirmed` are the recipes the person agreed to. `rooms` come from the checked room programme; `tender-brief` makes one from the documents. Open the project the rooms belong in, no longer the old one.

```js
import { inThisModel } from "/workspace/skills/programme-rooms/scripts/components.js"
import { besideModel } from "/workspace/skills/programme-rooms/scripts/open-model.js"
import { programmeRooms } from "/workspace/skills/programme-rooms/scripts/programme-rooms.js"
const agreed = [] // `no`, or without one the name, of each room the person agreed to leave out
const replaces = [] // `cards` of an earlier run that this one corrects
export default async () => {
  const { recipes, missing } = await inThisModel(read, confirmed)
  if (missing.length) return { missing }
  const { changes, ...plan } = programmeRooms({ rooms, recipes, fallback: "Classroom", story: 0, origin: await besideModel(read) })
  if (plan.left.some(({ no, name }) => !agreed.includes(no ?? name))) return { proposed: false, ...plan }
  const cards = []
  for (const [index, { steps }] of changes.entries()) {
    const title = `{count} … ${index + 1}/${changes.length}` // in the language of the person
    cards.push((await propose({ act: "preview", title, steps, replaces: index ? [] : replaces })).id)
  }
  return { cards, ...plan }
}
```

- `missing` are components the open model does not have. Ask which of its own to take, or have the person bring them over. Never swap one for a name that only sounds alike. Whether its library holds a window or door shows only when Archicad rehearses the card.
- A room takes the recipe of its own kind, otherwise `fallback`. Give a row `recipe` when it is not built like that: a store has no classroom windows. `recipe` in the answer says which one each room took; name the rooms on `fallback` to the person. `width` sets the length of its window wall, `height` what the brief demands.
- `left` are the rooms not drawn, with the reason: `noArea`, `noCount`, `noRecipe`, `noWalls` (the old project had none around such a room), or what does not fit. While one is open nothing is proposed: give it what it lacks, or ask the person and put it into `agreed`. Do not make up an area.
- `usualWindows` stands on a room that holds fewer windows than the recipe has for its width.

Propose in the run, as above, and never copy the steps by hand. Up to 50 rooms are one card: the person sees them before they are drawn, and takes them back in one step. For more than 100 rooms give the run its longest time, through the door `timeoutSeconds: 180`.

Whatever the person corrects, run it again with the `cards` of the last run in `replaces`. Without it both cards stay open, and accepting both draws the rooms on top of each other.

## What to say

How many rooms with which area together, against the programme; the rooms left out; whose components they are made of. The areas are rounded up to the next centimetre of depth. Archicad may count the doorway into a room's area, so its stamp can show a little more.

No rule was checked, neither daylight nor escape routes, and the proportions are the office's usual ones, not a design.$s_27fc01ac$,
  $s_52e20761${"title":"A room programme becomes rooms in Archicad"}$s_52e20761$::jsonb,
  true, 'always', 'e548df6afa616ea9cc0d57975050b5f1db66d22b9175186e0501e79ed3e7d2ff', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_22be73a1$---
name: programme-rooms
description: Drawing the rooms of a room programme (Raumprogramm) into the model open in Archicad, all at once and to their areas? Or learning from an old project how this office builds a kind of room, its walls, windows and doors.
metadata:
  title: A room programme becomes rooms in Archicad
---

# A room programme becomes rooms in Archicad

Before a design starts, somebody draws every room of the programme to its area, one by one, with the walls and windows the office always uses. This draws them all in one step, side by side in rows by group, for the architect to take up and arrange. **It does not arrange a floor plan**, and never say it did. Read `open-model` too: it says how a change to the model is proposed.

`read` in the scripts takes the input of cad-read beside the project id:

```js
// In ARCHOS's own chat
import tools from "agent-tools"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
const propose = async (input) => {
  const { text } = await tools.call_operation({ name: "cad-change", input: { id: "<project id>", ...input } })
  return { id: /Change ([0-9a-f-]{36}),/i.exec(text)?.[1] } // a proposal answers in text only
}
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`, and `propose` is `(input) => tools.cad_change({ id: "<project id>", ...input })`.

## 1. How this office builds

Look first among the skills of the office and of the project for its recipes. Without one, ask the person to open a finished project of the kind they now plan, and read it with [`scripts/office-recipes.js`](scripts/office-recipes.js):

```js
import { officeRecipes } from "/workspace/skills/programme-rooms/scripts/office-recipes.js"
export default async () => officeRecipes(read)
```

- Each kind of room comes with its usual measures, walls, windows, door and zone, by name. `seen` is how many such rooms there are, `inRooms` in how many of them the component stands. One room is no habit: say so.
- `kinds: { "Class 1a": "Classroom" }` puts names together that mean one kind.
- `openings` without a window or a door means none was found in the walls of such rooms. Say so and ask, instead of drawing a room nobody can enter.
- Show the kinds the person needs now in a short table and **have them confirm or correct it once**. Then offer to keep the recipes as a skill of the office, the JSON as a file in it. They hold names only, so they serve in the next project too.
- Where the office draws with favorites, `{ favorite: "…" }` in place of the build-up is better: a favorite brings its layer, surfaces and settings.

## 2. The rooms

`confirmed` are the recipes the person agreed to. `rooms` come from the checked room programme; `tender-brief` makes one from the documents. Open the project the rooms belong in, no longer the old one.

```js
import { inThisModel } from "/workspace/skills/programme-rooms/scripts/components.js"
import { besideModel } from "/workspace/skills/programme-rooms/scripts/open-model.js"
import { programmeRooms } from "/workspace/skills/programme-rooms/scripts/programme-rooms.js"
const agreed = [] // `no`, or without one the name, of each room the person agreed to leave out
const replaces = [] // `cards` of an earlier run that this one corrects
export default async () => {
  const { recipes, missing } = await inThisModel(read, confirmed)
  if (missing.length) return { missing }
  const { changes, ...plan } = programmeRooms({ rooms, recipes, fallback: "Classroom", story: 0, origin: await besideModel(read) })
  if (plan.left.some(({ no, name }) => !agreed.includes(no ?? name))) return { proposed: false, ...plan }
  const cards = []
  for (const [index, { steps }] of changes.entries()) {
    const title = `{count} … ${index + 1}/${changes.length}` // in the language of the person
    cards.push((await propose({ act: "preview", title, steps, replaces: index ? [] : replaces })).id)
  }
  return { cards, ...plan }
}
```

- `missing` are components the open model does not have. Ask which of its own to take, or have the person bring them over. Never swap one for a name that only sounds alike. Whether its library holds a window or door shows only when Archicad rehearses the card.
- A room takes the recipe of its own kind, otherwise `fallback`. Give a row `recipe` when it is not built like that: a store has no classroom windows. `recipe` in the answer says which one each room took; name the rooms on `fallback` to the person. `width` sets the length of its window wall, `height` what the brief demands.
- `left` are the rooms not drawn, with the reason: `noArea`, `noCount`, `noRecipe`, `noWalls` (the old project had none around such a room), or what does not fit. While one is open nothing is proposed: give it what it lacks, or ask the person and put it into `agreed`. Do not make up an area.
- `usualWindows` stands on a room that holds fewer windows than the recipe has for its width.

Propose in the run, as above, and never copy the steps by hand. Up to 50 rooms are one card: the person sees them before they are drawn, and takes them back in one step. For more than 100 rooms give the run its longest time, through the door `timeoutSeconds: 180`.

Whatever the person corrects, run it again with the `cards` of the last run in `replaces`. Without it both cards stay open, and accepting both draws the rooms on top of each other.

## What to say

How many rooms with which area together, against the programme; the rooms left out; whose components they are made of. The areas are rounded up to the next centimetre of depth. Archicad may count the doorway into a room's area, so its stamp can show a little more.

No rule was checked, neither daylight nor escape routes, and the proportions are the office's usual ones, not a design.
$f_22be73a1$, 'UTF8'), 5868, '22be73a1242871757349438b80430c441cb4727f93e64b3d8a601ec24ac57f83', true),
  ('scripts/components.js', convert_to($f_cfbc0792$import { sampleModel } from "/workspace/skills/model-lists/scripts/sample-model.js";

const NUMBER_AT_THE_END = /[\s\-_.]*\d+([.\-_/]\d+)*[a-z]?$/i;
const KIND_OF = { composite: "Composite", profile: "Profile", material: "BuildingMaterial", category: "ZoneCategory", layer: "Layer" };
const FIELD_OF = { composite: "compositeId", profile: "profileId", material: "buildingMaterialId", category: "categoryAttributeId" };
const STRUCTURE_OF = { composite: "Composite", profile: "Profile", material: "Basic" };
const FAVORITES_FOR = { wall: "Wall", window: "Window", door: "Door", zone: "Zone" };

/** The kind of a room by its name: "Classroom 1.02" is a Classroom. */
export const kindOf = (name) => name.replace(NUMBER_AT_THE_END, "") || name;

async function attributes(read) {
  const found = {};
  for (const [name, attributeType] of Object.entries(KIND_OF)) {
    const args = { attributeType };
    let page = await read({ view: "call", name: "attributes_get_attributes_by_type", arguments: args });
    found[name] = [...page.answer.attributes];
    while (page.nextPageToken) {
      page = await read({ view: "call", name: "attributes_get_attributes_by_type", arguments: args, pageToken: page.nextPageToken });
      found[name].push(...page.answer.attributes);
    }
  }
  return found;
}

/** What an element of `roomElements` is made of, by name: an index or GUID holds in one project only. */
export async function componentsOf(read, elements) {
  const known = await attributes(read);
  const names = Object.fromEntries(Object.entries(known).map(([kind, some]) => [kind, new Map(some.map(({ attributeId, name }) => [attributeId.guid.toUpperCase(), name]))]));
  const layers = new Map(known.layer.map(({ index, name }) => [index, name]));
  const byGuid = new Map(elements.map((one) => [one.guid, one]));
  return (guid) => {
    const { kind, details, layerIndex } = byGuid.get(guid);
    if (kind === "Door" || kind === "Window") return { part: details.libPart?.name };
    const way = Object.keys(FIELD_OF).find((one) => names[one].has(details[FIELD_OF[one]]?.guid?.toUpperCase()));
    const layer = layers.get(layerIndex);
    return {
      ...(way ? { [way]: names[way].get(details[FIELD_OF[way]].guid.toUpperCase()) } : {}),
      ...(way === "material" ? { thickness: details.begThickness } : {}), ...(layer ? { layer } : {}),
    };
  };
}

/** The recipes with what the open model calls their components, and what it does not have. A favorite goes before the build-up. */
export async function inThisModel(read, recipes) {
  const known = await attributes(read);
  const favorites = {};
  for (const [role, elementType] of Object.entries(FAVORITES_FOR)) {
    favorites[role] = (await read({ view: "call", name: "favorites_get_favorites_by_type", arguments: { elementType } })).answer.favorites;
  }
  const missing = [];
  const find = (kind, name, where) => {
    const one = known[kind].find((candidate) => candidate.name === name);
    if (!one) missing.push({ recipe: where, kind, name });
    return one;
  };
  const drawnAs = (role, one, where) => {
    if (one.favorite) {
      if (!favorites[role].includes(one.favorite)) missing.push({ recipe: where, kind: "favorite", name: one.favorite });
      return { favoriteName: one.favorite };
    }
    if (one.part) return { libraryPartName: one.part };
    const way = Object.keys(FIELD_OF).find((candidate) => one[candidate]);
    if (!way && role !== "zone") missing.push({ recipe: where, kind: role, name: null });
    const attribute = way && find(way, one[way], where);
    const layer = one.layer && find("layer", one.layer, where);
    return {
      ...(attribute ? { [FIELD_OF[way]]: { guid: attribute.attributeId.guid } } : {}), ...(way && STRUCTURE_OF[way] ? { structureType: STRUCTURE_OF[way] } : {}),
      ...(way === "material" ? { thickness: one.thickness } : {}), ...(layer ? { layerIndex: layer.index } : {}),
    };
  };
  const ready = Object.fromEntries(Object.entries(recipes).map(([name, recipe]) => [name, {
    ...recipe,
    walls: Object.fromEntries(Object.entries(recipe.walls).map(([role, one]) => [role, { ...one, drawnAs: drawnAs("wall", one, name) }])),
    openings: recipe.openings.map((one) => ({ ...one, drawnAs: drawnAs(one.type, one, name) })),
    zone: { ...recipe.zone, drawnAs: drawnAs("zone", recipe.zone ?? {}, name) },
  }]));
  return { recipes: ready, missing };
}

export default async function () {
  return Object.keys(await attributes(sampleModel()));
}
$f_cfbc0792$, 'UTF8'), 4486, 'cfbc0792a4785366b6d3325abe8c51ab0a487ba86aa84fe36befdf550ad3ae88', true),
  ('scripts/office-recipes.js', convert_to($f_da89068d$import { sampleModel } from "/workspace/skills/model-lists/scripts/sample-model.js";
import { componentsOf, kindOf } from "/workspace/skills/programme-rooms/scripts/components.js";
import { roomElements } from "/workspace/skills/programme-rooms/scripts/open-model.js";

const SHORTEST_EDGE = 0.3;
const PARALLEL = 0.05;
const REACH = 1.2;
const INSIDE = 0.1;
const round = (value) => Math.round(value * 1000) / 1000;
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

/**
 * How the office builds its rooms, read from a model it has finished: a recipe for each kind of room, by the names of its components.
 * read    takes the input of cad-read beside the project id and answers its result
 * kinds   { "<name of a room>": "<kind>" } where the office names one kind in several ways. Without it, rooms are one kind when they differ by a number at the end.
 */
export async function officeRecipes(read, { kinds = {} } = {}) {
  const model = await roomElements(read);
  const component = await componentsOf(read, model.elements);
  const byKind = new Map();
  for (const room of roomsWithEdges(model)) {
    const kind = kinds[room.name] ?? kindOf(room.name);
    byKind.set(kind, [...(byKind.get(kind) ?? []), room]);
  }
  const recipes = Object.fromEntries([...byKind].map(([kind, rooms]) => [kind, recipeOf(rooms, component)]));
  return { recipes, withoutName: model.rooms.filter(({ name }) => !name).length };
}

function roomsWithEdges({ elements, rooms }) {
  const walls = elements.filter(({ kind, details }) => kind === "Wall" && !details.arcAngle && details.geometryType !== "Polygonal").map(lineOf).filter(({ length }) => length > 0);
  const openings = elements.filter(({ kind }) => kind === "Door" || kind === "Window");
  return rooms.filter(({ name }) => name).map((room) => {
    const outline = edgesOf(room.outline);
    const within = outline.map(({ at, along, outward, length }) => [0, 1].map((axis) => at[axis] + (along[axis] * length) / 2 - outward[axis] * INSIDE));
    const others = rooms.filter((one) => one !== room && one.story === room.story && !within.some((point) => isIn(point, one)));
    const near = walls.filter(({ story }) => story === room.story);
    const edges = outline.map((edge) => edgeWith(edge, near, openings, others)).filter(Boolean);
    return { name: room.name, area: room.area, height: room.height, zone: room.guid, box: room.box, edges };
  });
}

function lineOf({ guid, story, details }) {
  const [x, y] = [details.begCoordinate.x, details.begCoordinate.y];
  const [dx, dy] = [details.endCoordinate.x - x, details.endCoordinate.y - y];
  const length = Math.hypot(dx, dy);
  const thickness = Math.max(details.begThickness ?? 0, details.endThickness ?? 0);
  return { guid, story, at: [x, y], along: [dx / length, dy / length], length, thickness, reach: thickness + Math.abs(details.offset ?? 0) + 0.1 };
}

function edgesOf(outline) {
  const turn = Math.sign(outline.reduce((sum, [x1, y1], index) => {
    const [x2, y2] = outline[(index + 1) % outline.length];
    return sum + x1 * y2 - x2 * y1;
  }, 0));
  return outline.map(([x, y], index) => {
    const [x2, y2] = outline[(index + 1) % outline.length];
    const length = Math.hypot(x2 - x, y2 - y);
    const along = [(x2 - x) / length, (y2 - y) / length];
    return { at: [x, y], along, length, outward: [along[1] * turn, -along[0] * turn] };
  }).filter(({ length }) => length > SHORTEST_EDGE);
}

/** The edge of a room with the thickest wall behind it, the openings in it and whether another room follows. */
function edgeWith(edge, walls, openings, others) {
  const project = ([x, y], axis) => (x - edge.at[0]) * axis[0] + (y - edge.at[1]) * axis[1];
  const behind = walls.filter((wall) => {
    if (Math.abs(wall.along[0] * edge.along[1] - wall.along[1] * edge.along[0]) > PARALLEL) return false;
    const end = [wall.at[0] + wall.along[0] * wall.length, wall.at[1] + wall.along[1] * wall.length];
    const [from, to] = [project(wall.at, edge.along), project(end, edge.along)].sort((a, b) => a - b);
    return Math.min(to, edge.length) - Math.max(from, 0) > SHORTEST_EDGE && Math.abs(project(wall.at, edge.outward)) <= wall.reach;
  });
  if (!behind.length) return null;
  const wall = behind.reduce((thickest, one) => (one.thickness > thickest.thickness ? one : thickest));
  const held = openings.filter(({ details }) => {
    const owner = behind.find(({ guid }) => guid.toUpperCase() === details.ownerElementId?.guid?.toUpperCase());
    const middle = owner && project([owner.at[0] + owner.along[0] * details.centerOffset, owner.at[1] + owner.along[1] * details.centerOffset], edge.along);
    return middle > 0 && middle < edge.length;
  });
  return { wall: wall.guid, thickness: wall.thickness, length: edge.length, openings: held, outside: !leadsToAnother(edge, others) };
}

function leadsToAnother({ at, along, outward, length }, others) {
  for (const part of [0.25, 0.5, 0.75]) {
    for (let away = 0.1; away <= REACH; away += 0.1) {
      const [x, y] = [0, 1].map((axis) => at[axis] + along[axis] * length * part + outward[axis] * away);
      if (others.some((one) => isIn([x, y], one))) return true;
    }
  }
  return false;
}

function isIn([x, y], { outline, holes }) {
  const inside = (corners) => corners.reduce((within, [x1, y1], index) => {
    const [x2, y2] = corners[(index + 1) % corners.length];
    return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !within : within;
  }, false);
  return inside(outline) && !holes.some(inside);
}

const has = (type) => ({ openings }) => openings.some(({ kind }) => kind === type);

/** The edges with the windows: those to the outside, or without one the thickest, as behind a terrace that is a room of its own. */
function windowEdges(edges) {
  const glazed = edges.filter(has("Window"));
  const outside = glazed.filter((edge) => edge.outside);
  const thickest = Math.max(...glazed.map(({ thickness }) => thickness));
  return outside.length ? outside : glazed.filter(({ thickness }) => thickness === thickest);
}

function recipeOf(rooms, component) {
  const sides = rooms.map(({ edges }) => {
    const window = windowEdges(edges);
    const corridor = edges.filter((edge) => !window.includes(edge) && has("Door")(edge));
    const outer = window.length ? window : edges.filter((edge) => edge.outside && !corridor.includes(edge));
    return { window: outer, corridor, sides: edges.filter((edge) => !edge.outside && !outer.includes(edge) && !corridor.includes(edge)) };
  });
  const walls = Object.fromEntries(["window", "corridor", "sides"].map((role) => [role, mostUsed(sides.map((one) => one[role].map(({ wall, length }) => [component(wall), length])))]).filter(([, one]) => one));
  const sizes = rooms.map(({ area, box: [left, low, right, high] }, index) => {
    const width = sides[index].window.reduce((longest, { length }) => Math.max(longest, length), 0) || Math.max(right - left, high - low);
    return { width, depth: (area ?? (right - left) * (high - low)) / width };
  });
  const opening = (type, wall) => {
    const each = sides.map((one) => one[wall].flatMap(({ openings }) => openings.filter(({ kind }) => kind === type)));
    const used = mostUsed(each.map((some) => some.map(({ guid, details }) => [{ ...component(guid), width: round(details.width), height: round(details.height), sill: round(details.sillHeight ?? 0) }, 1])));
    return used && { type: type.toLowerCase(), wall, ...used, count: type === "Door" ? 1 : median(each.filter(({ length }) => length).map(({ length }) => length)) };
  };
  const doorWall = sides.some(({ corridor }) => corridor.some(has("Door"))) ? "corridor" : "window";
  return {
    seen: rooms.length, areas: rooms.map(({ area }) => area && round(area)),
    width: round(median(sizes.map(({ width }) => width))), depth: round(median(sizes.map(({ depth }) => depth))), height: round(median(rooms.map(({ height }) => height))),
    walls, openings: [opening("Window", "window"), opening("Door", doorWall)].filter(Boolean), zone: mostUsed(rooms.map(({ zone }) => [[component(zone), 1]])),
  };
}

/** The component with the largest amount over all rooms, and in how many of the rooms it stands. */
function mostUsed(perRoom) {
  const found = new Map();
  perRoom.forEach((some, room) => {
    for (const [one, amount] of some) {
      const key = JSON.stringify(one);
      const entry = found.get(key) ?? { one, amount: 0, rooms: new Set() };
      entry.amount += amount;
      entry.rooms.add(room);
      found.set(key, entry);
    }
  });
  const best = [...found.values()].sort((a, b) => b.amount - a.amount)[0];
  return best ? { ...best.one, inRooms: best.rooms.size } : null;
}

export default async function () {
  return officeRecipes(sampleModel());
}
$f_da89068d$, 'UTF8'), 8797, 'da89068ddb4e0903429dd93474b6d961e20a84b4c37828de0825dc8a3db5bbf9', true),
  ('scripts/open-model.js', convert_to($f_149a64ed$import { sampleModel } from "/workspace/skills/model-lists/scripts/sample-model.js";

const DETAILS_A_CALL = 500;
const BOXES_A_CALL = 2000;
const ROWS_A_CALL = 5000;
const FLOOR_PLAN = [{ databaseId: { guid: "d5d16dd4-093f-4674-895d-410d634d8c7e" } }];
const millimetres = (value) => Math.round(value * 1000) / 1000;

async function everyPage(read, name, args, list) {
  const found = [];
  for (let pageToken = null, more = true; more; more = Boolean(pageToken)) {
    const page = await read({ view: "call", name, arguments: args, ...(pageToken ? { pageToken } : {}) });
    found.push(...page.answer[list]);
    pageToken = page.nextPageToken;
  }
  return found;
}

async function elementsOf(read, filter) {
  const found = [];
  for (let total = 1; found.length < total; ) {
    const { answer } = await read({ view: "call", name: "elements_get_element_table", arguments: { columns: [{ field: "ElementType" }], databases: FLOOR_PLAN, filter, offset: found.length, limit: ROWS_A_CALL } });
    total = answer.rows.length ? answer.totalRowCount : 0;
    found.push(...answer.rows);
  }
  return found.map(([guid, kind]) => ({ guid, kind }));
}

async function answersFor(read, elements, { name, list, size, more = {} }) {
  const found = [];
  for (let start = 0; start < elements.length; start += size) {
    const part = elements.slice(start, start + size);
    const answers = await everyPage(read, name, { elements: part.map(({ guid }) => ({ elementId: { guid } })), ...more }, list);
    if (answers.length !== part.length) throw new Error(`${name} answered for ${answers.length} of ${part.length} elements.`);
    found.push(...answers);
  }
  return found;
}

/** The walls, doors, windows and rooms of the open model and nothing else, so that a whole finished project fits into one run. */
export async function roomElements(read) {
  const elements = await elementsOf(read, { types: ["Wall", "Door", "Window", "Zone"] });
  const described = await answersFor(read, elements, { name: "elements_get_details_of_elements", list: "detailsOfElements", size: DETAILS_A_CALL, more: { fields: ["type", "floorIndex", "layerIndex", "details"] } });
  const known = elements.map((one, index) => ({ ...one, story: described[index]?.floorIndex ?? null, layerIndex: described[index]?.layerIndex, details: described[index]?.details })).filter(({ details }) => details && !details.error);
  const zones = known.filter(({ kind }) => kind === "Zone");
  const quantities = await answersFor(read, zones, { name: "elements_get_quantities_of_elements", list: "quantitiesOfElements", size: DETAILS_A_CALL });
  const points = (outline) => (outline ?? []).map(({ x, y }) => [x, y]);
  const rooms = zones.map(({ guid, story, details }, index) => {
    const outline = points(details.polygonOutline);
    const [xs, ys] = [0, 1].map((axis) => outline.map((corner) => corner[axis]));
    return { guid, story, name: details.name, height: details.height, area: quantities[index]?.quantities?.netArea ?? null, outline, holes: (details.holes ?? []).map(({ polygonOutline }) => points(polygonOutline)), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  return { elements: known, rooms };
}

/** The first free place east of everything on the floor plan, its lines and drawings too, for `origin`. */
export async function besideModel(read, distance = 10) {
  const elements = await elementsOf(read, {});
  const solid = await answersFor(read, elements, { name: "elements_get3_d_bounding_boxes", list: "boundingBoxes3D", size: BOXES_A_CALL });
  const onlyInPlan = elements.filter((_, index) => !solid[index]?.boundingBox3D);
  const flat = await answersFor(read, onlyInPlan, { name: "elements_get2_d_bounding_boxes", list: "boundingBoxes2D", size: BOXES_A_CALL });
  const boxes = [...solid.map((one) => one?.boundingBox3D), ...flat.map((one) => one?.boundingBox2D)].filter(Boolean);
  if (!boxes.length) return [0, 0];
  const [east, south] = boxes.reduce(([right, low], { xMax, yMin }) => [Math.max(right, xMax), Math.min(low, yMin)], [-Infinity, Infinity]);
  return [millimetres(east + distance), millimetres(south)];
}

export default async function () {
  const { elements, rooms } = await roomElements(sampleModel());
  return { elements: elements.length, rooms: rooms.map(({ name, area }) => ({ name, area })) };
}
$f_149a64ed$, 'UTF8'), 4340, '149a64edbfc5292bfcb22a5bfad413d4be0de00741355c0dafa6ea74024abffc', true),
  ('scripts/programme-rooms.js', convert_to($f_15fa8ef2$import { roomSteps } from "/workspace/skills/office-rooms/scripts/room.js";
import { kindOf } from "/workspace/skills/programme-rooms/scripts/components.js";

const CLEARANCE = 0.1;
const DOOR_FROM_CORNER = 0.3;
const ROOMS_A_CHANGE = 50;
const LISTS = ["wallsData", "windowsData", "doorsData", "zonesData"];
const COMMANDS = ["elements_create_walls", "elements_create_windows", "elements_create_doors", "elements_create_zones"];
const round = (value) => Math.round(value * 1000) / 1000;
const upToCentimetre = (value) => Math.ceil(value * 100 - 1e-6) / 100;
const named = ({ favorite, composite, profile, material, part, thickness, layer, width, height }) => [favorite ?? composite ?? profile ?? material ?? part, thickness, part && width, part && height, !favorite && layer && `(${layer})`].filter(Boolean).join(" ");

/**
 * Every room of a room programme as a rectangle of its area, side by side in rows, a new row for each group: `changes` hold the steps for cad-change, 50 rooms each, because Archicad rehearses no more in the time it has.
 * rooms      rows of a checked room programme: { no, group, name, count, area }, and where wanted `recipe`, `width` (window wall) or `height`
 * recipes    from `inThisModel`; a room takes the one it names, the one of its kind by name, or `fallback`
 * origin     the inner south-west corner of the first room; rows run east and follow each other to the north
 * rowLength  where a row ends, in metres; gap the free space between two rooms
 */
export function programmeRooms({ rooms, recipes, fallback, origin = [0, 0], story, windowSide = "south", rowLength = 60, gap = 2 }) {
  const drawn = [];
  const left = [];
  for (const room of rooms) {
    const plan = planned(room, recipes, fallback);
    if (plan.why) left.push({ no: room.no ?? null, name: room.name, why: plan.why });
    else for (let index = 1; index <= room.count; index += 1) drawn.push({ ...plan, number: numberOf(room, index) });
  }
  const sideways = windowSide === "east" || windowSide === "west";
  const placed = inRows(drawn, { origin, rowLength, gap, sideways });
  const changes = [];
  const pieces = new Map();
  for (const [index, room] of placed.entries()) {
    if (index % ROOMS_A_CHANGE === 0) changes.push(LISTS.map(() => []));
    const made = roomSteps({ ...room.shape, origin: room.at, story, windowSide, zone: { ...room.shape.zone, number: room.number } });
    append(changes.at(-1), made.steps, room.components);
    for (const { favorite, unit, amount } of made.pieces) pieces.set(favorite, { component: favorite, unit, amount: round((pieces.get(favorite)?.amount ?? 0) + amount) });
  }
  return {
    changes: changes.map((merged) => ({ steps: COMMANDS.map((command, index) => ({ command, params: { [LISTS[index]]: merged[index] } })).filter((_, index) => merged[index].length) })),
    left, pieces: [...pieces.values()],
    rooms: placed.map(({ number, name, recipe, shape, wanted, windows, usualWindows }) => ({ number, name, recipe, width: shape.width, depth: shape.depth, area: round(shape.width * shape.depth), wanted, windows, ...(windows < usualWindows ? { usualWindows } : {}) })),
    area: { wanted: round(placed.reduce((sum, { wanted }) => sum + wanted, 0)), drawn: round(placed.reduce((sum, { shape }) => sum + shape.width * shape.depth, 0)) },
    box: placed.length ? [origin[0], origin[1], ...[0, 1].map((axis) => round(Math.max(...placed.map(({ at, size }) => at[axis] + size[axis]))))] : null,
  };
}

const numberOf = ({ no, name, count }, index) => (count > 1 ? `${no ?? name}-${index}` : String(no ?? name));

function planned(room, recipes, fallback) {
  if (!(room.area > 0)) return { why: "noArea" };
  if (!Number.isInteger(room.count) || room.count < 1) return { why: "noCount" };
  const recipe = room.recipe ?? [room.name, kindOf(room.name)].find((name) => recipes[name]) ?? fallback;
  const taken = recipes[recipe];
  if (!taken) return { why: "noRecipe" };
  if (!Object.keys(taken.walls).length) return { why: "noWalls" };
  const width = round(room.width ?? Math.round(Math.sqrt((room.area * taken.width) / taken.depth) * 100) / 100);
  const height = room.height ?? taken.height;
  const components = new Map();
  const keyOf = (one) => {
    const key = named(one);
    components.set(key, one.drawnAs);
    return key;
  };
  const wallOf = (role) => taken.walls[role] ?? taken.walls.sides ?? taken.walls.corridor ?? taken.walls.window;
  const depth = upToCentimetre(room.area / width);
  const { openings, windows, usualWindows } = openingsOf(taken, { width, depth }, keyOf);
  const shape = {
    width, depth, height, openings,
    walls: Object.fromEntries(["window", "corridor", "sides"].map((role) => [role, keyOf(wallOf(role))])), zone: { favorite: "zone", name: room.name },
  };
  components.set("zone", taken.zone.drawnAs);
  try {
    roomSteps({ ...shape, story: 0, zone: { ...shape.zone, number: "1" } });
  } catch (error) {
    return { why: error.message };
  }
  return { name: room.name, group: room.group, recipe, wanted: room.area, shape, components, windows, usualWindows };
}

/** The doors of a recipe near a corner, and its windows spread over the rest of their wall: as many as usual for its length, or as many as fit. */
function openingsOf(taken, size, keyOf) {
  const drawn = ({ width, height, sill, count: _count, fromLeft: _fromLeft, drawnAs, ...one }, fromLeft) => ({ type: one.type, wall: one.wall, favorite: keyOf({ ...one, drawnAs, width, height }), width, height, sill, fromLeft });
  const doors = taken.openings.filter(({ type }) => type === "door").map((one) => drawn(one, one.fromLeft ?? DOOR_FROM_CORNER));
  let usualWindows = 0;
  const windows = taken.openings.filter(({ type }) => type === "window").flatMap((one) => {
    const along = one.wall === "left" || one.wall === "right" ? "depth" : "width";
    const taker = doors.filter(({ wall }) => wall === one.wall).reduce((end, door) => Math.max(end, door.fromLeft + door.width), 0);
    const free = size[along] - taker;
    const usual = Math.max(1, Math.round(((one.count ?? 1) * size[along]) / taken[along]));
    const count = Math.max(0, Math.min(usual, Math.floor((free - CLEARANCE) / (one.width + CLEARANCE))));
    usualWindows += usual;
    const between = (free - count * one.width) / (count + 1);
    return Array.from({ length: count }, (_, index) => drawn(one, taker + between + index * (between + one.width)));
  });
  return { openings: [...windows, ...doors], windows: windows.length, usualWindows };
}

function inRows(rooms, { origin, rowLength, gap, sideways }) {
  let [x, y, deepest, group] = [origin[0], origin[1], 0, rooms[0]?.group];
  return rooms.map((room) => {
    const size = sideways ? [room.shape.depth, room.shape.width] : [room.shape.width, room.shape.depth];
    const newGroup = room.group !== group;
    if (newGroup || (x > origin[0] && x + size[0] > origin[0] + rowLength)) {
      [x, y, deepest, group] = [origin[0], round(y + deepest + (newGroup ? 2 : 1) * gap), 0, room.group];
    }
    const at = [x, y];
    x = round(x + size[0] + gap);
    deepest = Math.max(deepest, size[1]);
    return { ...room, at, size };
  });
}

/** Adds the steps of one room to those of all, its openings on its own walls. */
function append(merged, steps, components) {
  const before = merged[0].length;
  for (const { command, params } of steps) {
    const items = Object.values(params)[0].map(({ favoriteName, ownerWallId, ...item }) => ({
      ...components.get(favoriteName), ...item,
      ...(ownerWallId ? { ownerWallId: { resultOf: { commandIndex: 0, path: ownerWallId.resultOf.path.replace(/\d+/, (index) => Number(index) + before) } } } : {}),
    }));
    merged[COMMANDS.indexOf(command)].push(...items);
  }
}

export default async function () {
  const drawnAs = (favoriteName) => ({ favorite: favoriteName, drawnAs: { favoriteName } });
  const classroom = {
    width: 9, depth: 7, height: 3.2, walls: { window: drawnAs("Exterior wall"), corridor: drawnAs("Interior wall"), sides: drawnAs("Partition") }, zone: drawnAs("Teaching"),
    openings: [{ type: "window", wall: "window", width: 2.2, height: 1.8, sill: 0.9, count: 3, ...drawnAs("Classroom window") }, { type: "door", wall: "corridor", width: 1.1, height: 2.2, sill: 0, ...drawnAs("Classroom door") }],
  };
  return programmeRooms({ story: 0, fallback: "Classroom", recipes: { Classroom: classroom }, rooms: [{ no: "1.1", group: "Teaching", name: "Classroom", count: 4, area: 63 }, { no: "2.1", group: "Staff", name: "Office", count: 1, area: 12 }, { no: "2.2", group: "Staff", name: "Lavatory", count: 1, area: null }] });
}
$f_15fa8ef2$, 'UTF8'), 8610, '15fa8ef2610bb146c23a5cd5447720bf51c410d21f7a1e8153565044efba9558', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'programme-rooms'
  AND "platform_skills"."revision" = 'e548df6afa616ea9cc0d57975050b5f1db66d22b9175186e0501e79ed3e7d2ff'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'programme-rooms' AND "created_by" = 'migration' AND "revision" = 'e548df6afa616ea9cc0d57975050b5f1db66d22b9175186e0501e79ed3e7d2ff'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

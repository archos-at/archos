-- 0403: the platform skill model-stamps works out the rooms of a story from its
-- walls and proposes room stamps, flats and door numbers as one change.
-- Generated through bff/skills/folder.ts; a skill of that name is left as it is.
-- model-stamps: 4 files, revision ec3ca7816ba8098fcd8785d9276bb132d33e45a691914ec18f58c4ca8142bfcc
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'model-stamps',
  $s_affb16bb$Setting room stamps, flat numbers or door numbers in the model open in Archicad, or walls moved and the rooms no longer fit? Finds the rooms from the walls, also where Archicad's own room search fails.$s_affb16bb$,
  $s_a37d8f04$# Room, flat and door stamps from the walls

Offices trace every room by hand and type every number, because Archicad finds no room where walls do not quite meet. Here the rooms are worked out from the walls, everything goes to the person as one card, and what is unsure is asked. Read `open-model` too: it says how a change to the model is proposed.

## Look first

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { readRooms, overview } from "/workspace/skills/model-stamps/scripts/stamps.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => overview(await readRooms(read, { story: 0 }))
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`. Each room has a key for this reading, its area between the wall faces, where its doors lead and what stands in it. No room at all where there should be some means a wide opening in the walls: light up the walls around it.

## What only people know

- **How the office numbers.** Look among the skills of the office and of the project, then at the numbers that already stand in the model. Found neither, ask once, with an example: "T-01 through the whole house, or 01-T1 for each flat?" Once it is settled, offer to keep it as a skill of the office.
- **The names.** A toilet or a bath inside, a stair, a kitchen: that names a room. Area and doors alone do not tell a bedroom from a study, so propose those names and say that they are proposed.
- **The flats.** `shared` are the rooms no flat owns: the stairwell, and the corridor from which the flats are entered. What hangs together behind one door from there is a flat.

## Propose

```js
const { change, left } = stampChange(await readRooms(read, { story: 0 }), {
  names: { R1: "Stiegenhaus", R2: "Vorraum" }, shared: ["R1"],
  roomNumber: ({ unit, index }) => `${unit ?? "A"}.${index}`, doorNumber: ({ index }) => `T-0${index}`,
})
```

- `change` goes to `cad-change` `act: preview` as it stands, with a title. Read and propose in one script, so that the keys fit the outlines.
- Rooms and flats are counted clockwise from their way in. The head of `stampChange` in [`scripts/stamps.js`](scripts/stamps.js) says every option: where counting begins on the next story, the favorite of the stamp.
- A property that holds the flat, and classifications, need a room that stands. Once the card is carried out, run the same script again with `unitProperty`: that is the second card. Say so with the first.

## When walls have moved

```js
const { change, rooms, left } = followChange(await readRooms(read, { story: 0 }))
```

`change` is a card like the first: it lays each stamped room along the walls and columns as they stand now, and the room keeps its number, name and properties. `rooms` says the area before and after, so tell the person those. A wall that is gone leaves two stamps in one room, and a new wall leaves a room without one: which stamp stays, and what the new room is called, is theirs to say. Lay the moved rooms first, then stamp the new ones as a second card.

## What to say

- `left` names every room that is not in the card, and why. `to check` with a `gap` is a wall that ends short of the next one, with the distance: the area is worked out as if it met. Light the wall up and ask. On a yes the key goes into `confirmed`.
- A curved, polygonal or curtain wall is to check too: its outline comes from the reference line and is near, not exact.
- A room that has a stamp keeps it. `fits: false` means that it no longer lies along the walls: that is the section above. `roomless` are stamps that stand in no room at all.
- `stampsHidden`: the open plan hides every stamp, as Archicad's own "Building Plans" view does. Say so with the card, or the person sees nothing afterwards: Document > Model View > Model View Options, Zone Stamps.
- Where a stamp shows a little more than `area` and still `fits`, the project counts the floor in its door openings as part of the room (Project Preferences, Zones). Name both numbers when someone compares.
- A room without a wall towards a stair opening or an open kitchen reaches to the next wall. `large jump` asks before a stamp someone ended there by hand is stretched: over 25 % is not a moved wall as a rule.
- Walls that came in from an IFC file as an object count as walls. `unreadWalls` are those whose solid could not be read: the rooms beside them may be wrong, so light them up.
- Columns are taken off the area, also those that stand half in a wall. A clad, slanted or profiled one is to check. An office that counts columns in sets them to no effect on zones in Archicad.
- Rooms do not move by themselves when a wall does. Say so once, and offer to look again after changes.$s_a37d8f04$,
  $s_666ba0b9${"title":"Room, flat and door stamps from the walls"}$s_666ba0b9$::jsonb,
  true, 'always', 'ec3ca7816ba8098fcd8785d9276bb132d33e45a691914ec18f58c4ca8142bfcc', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_11383a75$---
name: model-stamps
description: Setting room stamps, flat numbers or door numbers in the model open in Archicad, or walls moved and the rooms no longer fit? Finds the rooms from the walls, also where Archicad's own room search fails.
metadata:
  title: Room, flat and door stamps from the walls
---

# Room, flat and door stamps from the walls

Offices trace every room by hand and type every number, because Archicad finds no room where walls do not quite meet. Here the rooms are worked out from the walls, everything goes to the person as one card, and what is unsure is asked. Read `open-model` too: it says how a change to the model is proposed.

## Look first

```js
// In ARCHOS's own chat
import tools from "agent-tools"
import { readRooms, overview } from "/workspace/skills/model-stamps/scripts/stamps.js"
const read = async (input) => (await tools.call_operation({ name: "cad-read", input: { id: "<project id>", ...input } })).data.result
export default async () => overview(await readRooms(read, { story: 0 }))
```

Through the door `read` is `(input) => tools.cad_read({ id: "<project id>", ...input })`. Each room has a key for this reading, its area between the wall faces, where its doors lead and what stands in it. No room at all where there should be some means a wide opening in the walls: light up the walls around it.

## What only people know

- **How the office numbers.** Look among the skills of the office and of the project, then at the numbers that already stand in the model. Found neither, ask once, with an example: "T-01 through the whole house, or 01-T1 for each flat?" Once it is settled, offer to keep it as a skill of the office.
- **The names.** A toilet or a bath inside, a stair, a kitchen: that names a room. Area and doors alone do not tell a bedroom from a study, so propose those names and say that they are proposed.
- **The flats.** `shared` are the rooms no flat owns: the stairwell, and the corridor from which the flats are entered. What hangs together behind one door from there is a flat.

## Propose

```js
const { change, left } = stampChange(await readRooms(read, { story: 0 }), {
  names: { R1: "Stiegenhaus", R2: "Vorraum" }, shared: ["R1"],
  roomNumber: ({ unit, index }) => `${unit ?? "A"}.${index}`, doorNumber: ({ index }) => `T-0${index}`,
})
```

- `change` goes to `cad-change` `act: preview` as it stands, with a title. Read and propose in one script, so that the keys fit the outlines.
- Rooms and flats are counted clockwise from their way in. The head of `stampChange` in [`scripts/stamps.js`](scripts/stamps.js) says every option: where counting begins on the next story, the favorite of the stamp.
- A property that holds the flat, and classifications, need a room that stands. Once the card is carried out, run the same script again with `unitProperty`: that is the second card. Say so with the first.

## When walls have moved

```js
const { change, rooms, left } = followChange(await readRooms(read, { story: 0 }))
```

`change` is a card like the first: it lays each stamped room along the walls and columns as they stand now, and the room keeps its number, name and properties. `rooms` says the area before and after, so tell the person those. A wall that is gone leaves two stamps in one room, and a new wall leaves a room without one: which stamp stays, and what the new room is called, is theirs to say. Lay the moved rooms first, then stamp the new ones as a second card.

## What to say

- `left` names every room that is not in the card, and why. `to check` with a `gap` is a wall that ends short of the next one, with the distance: the area is worked out as if it met. Light the wall up and ask. On a yes the key goes into `confirmed`.
- A curved, polygonal or curtain wall is to check too: its outline comes from the reference line and is near, not exact.
- A room that has a stamp keeps it. `fits: false` means that it no longer lies along the walls: that is the section above. `roomless` are stamps that stand in no room at all.
- `stampsHidden`: the open plan hides every stamp, as Archicad's own "Building Plans" view does. Say so with the card, or the person sees nothing afterwards: Document > Model View > Model View Options, Zone Stamps.
- Where a stamp shows a little more than `area` and still `fits`, the project counts the floor in its door openings as part of the room (Project Preferences, Zones). Name both numbers when someone compares.
- A room without a wall towards a stair opening or an open kitchen reaches to the next wall. `large jump` asks before a stamp someone ended there by hand is stretched: over 25 % is not a moved wall as a rule.
- Walls that came in from an IFC file as an object count as walls. `unreadWalls` are those whose solid could not be read: the rooms beside them may be wrong, so light them up.
- Columns are taken off the area, also those that stand half in a wall. A clad, slanted or profiled one is to check. An office that counts columns in sets them to no effect on zones in Archicad.
- Rooms do not move by themselves when a wall does. Say so once, and offer to look again after changes.
$f_11383a75$, 'UTF8'), 5124, '11383a75194b073900a9ee75bb41561fe43270ab88821e3754ccf834c2a4f46d', true),
  ('scripts/outline.js', convert_to($f_dff244d0$const TOUCH = 0.0025;
const PROBE = 0.001;
const EMBED = 0.02;
const SAME_CORNER = 0.02;
const LONGEST_MITRE = 5;
const SLOPPY = 0.02;
const BRIDGE = 0.15;
const ARC_STEP = Math.PI / 72;
const NARROWEST = 0.1;

const cross = ([ax, ay], [bx, by]) => ax * by - ay * bx;
const minus = ([ax, ay], [bx, by]) => [ax - bx, ay - by];
const along = ([x, y], [dx, dy], by) => [x + dx * by, y + dy * by];
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const direction = (a, b) => minus(b, a).map((one) => one / distance(a, b));
export const sidesOf = (corners) => corners.map((corner, index) => [corner, corners[(index + 1) % corners.length]]);
const signedArea = (corners) => sidesOf(corners).reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2;
const boxOf = (corners) => [0, 1].flatMap((axis) => [Math.min(...corners.map((one) => one[axis])), Math.max(...corners.map((one) => one[axis]))]);

export function isInside([x, y], corners) {
  return sidesOf(corners).reduce((within, [[x1, y1], [x2, y2]]) => (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !within : within), false);
}

export function toSide(point, [a, b]) {
  const length = distance(a, b);
  if (!length) return distance(point, a);
  const [dx, dy] = direction(a, b);
  const at = Math.min(length, Math.max(0, (point[0] - a[0]) * dx + (point[1] - a[1]) * dy));
  return distance(point, along(a, [dx, dy], at));
}

/** The footprint of a wall, counterclockwise. A wall runs from begin to end; `flipped` puts its body to the left of its reference line. */
export function footprint({ begin, end, thicknessAtBegin, thicknessAtEnd, offsetFromOutside, flipped, arcAngle = 0 }) {
  const side = flipped ? 1 : -1;
  const faces = (thickness) => [-offsetFromOutside * side, (thickness - offsetFromOutside) * side].sort((a, b) => a - b);
  const [right, left] = [faces(thicknessAtBegin), faces(thicknessAtEnd)];
  if (!arcAngle) {
    const [dx, dy] = direction(begin, end);
    const normal = [-dy, dx];
    return [along(begin, normal, right[0]), along(end, normal, left[0]), along(end, normal, left[1]), along(begin, normal, right[1])];
  }
  const turn = Math.sign(arcAngle);
  const radius = distance(begin, end) / 2 / Math.sin(Math.abs(arcAngle) / 2);
  const [dx, dy] = direction(begin, end);
  const middle = along(between(begin, end), [-dy, dx], turn * radius * Math.cos(arcAngle / 2));
  const from = Math.atan2(begin[1] - middle[1], begin[0] - middle[0]);
  const steps = Math.max(2, Math.ceil(Math.abs(arcAngle) / ARC_STEP));
  const face = (offset) => Array.from({ length: steps + 1 }, (_, index) => {
    const angle = from + (arcAngle * index) / steps;
    return along(middle, [Math.cos(angle), Math.sin(angle)], radius - turn * offset);
  });
  return [...face(right[0]), ...face(right[1]).reverse()];
}

/** The footprint of a column around its centre. A round one gets as many corners as a circle needs, and the area of the circle. */
export function columnFootprint({ centre, width, depth, angle = 0, round = false }) {
  const count = 36;
  const radius = (width / 2) * Math.sqrt((2 * Math.PI) / (count * Math.sin((2 * Math.PI) / count)));
  const corners = round
    ? Array.from({ length: count }, (_, index) => [radius * Math.cos((2 * Math.PI * index) / count), radius * Math.sin((2 * Math.PI * index) / count)])
    : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [(x * width) / 2, (y * depth) / 2]);
  return corners.map(([x, y]) => [centre[0] + x * Math.cos(angle) - y * Math.sin(angle), centre[1] + x * Math.sin(angle) + y * Math.cos(angle)]);
}

/** The outlines a body of Archicad's 3D model leaves in a level plane; null when its faces do not close. */
export function slicedAt({ vertices, polygons }, height) {
  const next = new Map();
  const keyOf = (corner) => corner.map((one) => Math.round(one * 1e4)).join(" ");
  for (const { vertexIds, holes = [] } of polygons) {
    const crossings = [vertexIds, ...holes.map((hole) => hole.vertexIds ?? hole)].flatMap(sidesOf).flatMap(([from, to]) => {
      const [a, b] = [vertices[from], vertices[to]];
      if (a.z > height === b.z > height) return [];
      const part = (height - a.z) / (b.z - a.z);
      return [[a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part]];
    }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const [a, b] = [crossings[index], crossings[index + 1]];
      if (keyOf(a) === keyOf(b)) continue;
      for (const [from, to] of [[a, b], [b, a]]) next.set(keyOf(from), [...(next.get(keyOf(from)) ?? []), to]);
    }
  }
  if ([...next.values()].some((ends) => ends.length % 2)) return null;
  const outlines = [];
  for (const start of next.keys()) {
    const outline = [];
    for (let at = start, way = next.get(at).pop(); way; way = next.get(at).pop()) {
      const back = next.get(keyOf(way));
      back.splice(back.findIndex((one) => keyOf(one) === at), 1);
      outline.push(way);
      at = keyOf(way);
    }
    if (outline.length > 2) outlines.push(outline);
  }
  return outlines;
}

/** Whether two outlines share more than an edge. */
export function overlap(one, other) {
  const within = (outline) => sidesOf(signedArea(outline) < 0 ? [...outline].reverse() : outline).flatMap(([a, b]) => {
    const [length, way] = [distance(a, b), direction(a, b)];
    if (length < 4 * SLOPPY) return [];
    const count = Math.ceil(length / 0.25) + 1;
    return Array.from({ length: count }, (_, index) => along(along(a, way, 2 * SLOPPY + ((length - 4 * SLOPPY) * index) / (count - 1)), [-way[1], way[0]], SLOPPY)).filter((point) => isInside(point, outline));
  });
  return within(one).some((point) => isInside(point, other)) || within(other).some((point) => isInside(point, one));
}

/** `bodies`: { guid, corners, ends }. A straight wall has the four corners of `footprint` and names the begin and end of its reference line. */
function joined(bodies) {
  const capsOf = (one) => (one.ends ? [{ at: one.ends[0], first: 0, second: 3 }, { at: one.ends[1], first: 2, second: 1 }] : []);
  const wayOf = ({ corners }, index) => direction(corners[[1, 0, 3, 2][index]], corners[index]);
  const caps = bodies.flatMap((body, owner) => capsOf(body).map((cap) => ({ ...cap, owner, body })));
  const reaching = bodies.map((body) => (body.ends ? body.corners.map((corner, index) => along(corner, wayOf(body, index), BRIDGE)) : body.corners));
  const boxes = reaching.map(boxOf);
  const closed = bodies.map(({ corners }) => [...corners]);
  const gaps = [];
  for (const cap of caps) {
    const { owner, body, first, second, at } = cap;
    const partners = caps.filter((one) => one.owner !== owner && distance(one.at, at) <= SAME_CORNER);
    const mitre = partners.length === 1 ? mitreOf(cap, partners[0], wayOf) : null;
    if (mitre) {
      [closed[owner][first], closed[owner][second]] = mitre;
      continue;
    }
    const [one, other] = [body.corners[first], body.corners[second]];
    const reachOf = (point, way) => bodies.reduce((nearest, _, index) => (index === owner || isFar(point, boxes[index]) ? nearest : Math.min(nearest, hits(along(point, way, -PROBE), way, reaching[index]) - PROBE)), Infinity);
    const inward = direction(one, other);
    const [fromOne, fromOther, fromMiddle] = [reachOf(along(one, inward, PROBE), wayOf(body, first)), reachOf(along(other, inward, -PROBE), wayOf(body, second)), reachOf(between(one, other), wayOf(body, first))];
    const nearest = Math.min(fromOne, fromOther, fromMiddle);
    if (nearest > BRIDGE) continue;
    const on = (reach) => (reach < -PROBE / 2 ? 0 : Math.max(0, reach <= BRIDGE ? reach : nearest) + EMBED);
    closed[owner][first] = along(one, wayOf(body, first), on(fromOne));
    closed[owner][second] = along(other, wayOf(body, second), on(fromOther));
    if (nearest > SLOPPY) gaps.push({ wall: body.guid, at: between(one, other), width: nearest, near: Math.hypot(nearest, distance(one, other) / 2) + 2 * TOUCH });
  }
  return { closed, gaps };
}

const isFar = ([x, y], [left, right, low, high]) => x < left - BRIDGE || x > right + BRIDGE || y < low - BRIDGE || y > high + BRIDGE;

/** Two walls whose reference lines end in one corner meet as Archicad joins them: each face runs on to the matching face of the other. */
function mitreOf(cap, partner, wayOf) {
  const faces = [[cap.first, partner.second], [cap.second, partner.first]].map(([mine, theirs]) => {
    const [corner, way] = [cap.body.corners[mine], wayOf(cap.body, mine)];
    const [facing, side] = [partner.body.corners[theirs], wayOf(partner.body, theirs)];
    const slope = cross(way, side);
    return Math.abs(slope) < 0.05 ? null : along(corner, way, cross(minus(facing, corner), side) / slope);
  });
  const wide = Math.max(distance(cap.body.corners[cap.first], cap.body.corners[cap.second]), distance(partner.body.corners[partner.first], partner.body.corners[partner.second]));
  return faces.every((point) => point && distance(point, cap.at) <= LONGEST_MITRE * wide) ? faces : null;
}

function hits(start, way, corners) {
  if (isInside(start, corners)) return 0;
  let nearest = Infinity;
  for (const [a, b] of sidesOf(corners)) {
    const side = minus(b, a);
    const slope = cross(way, side);
    if (Math.abs(slope) < 1e-9) continue;
    const reach = cross(minus(a, start), side) / slope;
    const share = cross(minus(a, start), way) / slope;
    if (reach >= 0 && share >= 0 && share <= 1) nearest = Math.min(nearest, reach);
  }
  return nearest;
}

/** The free spaces that the walls close off: { corners, holes, area, at, gaps }, and what could not be traced. */
export function spacesBetween(bodies) {
  const { closed, gaps } = joined(bodies);
  const walls = closed.map((corners) => (signedArea(corners) < 0 ? [...corners].reverse() : corners)).map((corners) => ({ corners, box: boxOf(corners) }));
  const { loops, open } = tracedLoops(freeEdges(walls));
  const outlines = loops.map(simplified).filter((corners) => corners.length > 2);
  const islands = outlines.filter((corners) => signedArea(corners) < 0);
  const spaces = outlines.filter((corners) => signedArea(corners) > 0).map((corners) => ({ corners, holes: [], area: signedArea(corners) }))
    .filter(({ corners, area }) => (2 * area) / sidesOf(corners).reduce((sum, [a, b]) => sum + distance(a, b), 0) >= NARROWEST)
    .sort((a, b) => a.area - b.area);
  for (const island of islands) {
    const holder = spaces.find(({ corners, area }) => area > -signedArea(island) && island.every((corner) => isInside(corner, corners) || sidesOf(corners).some((side) => toSide(corner, side) < TOUCH)));
    if (!holder) continue;
    holder.holes.push(island);
    holder.area += signedArea(island);
  }
  for (const space of spaces) {
    space.at = middleOf(space);
    space.gaps = gaps.filter(({ at, near }) => [space.corners, ...space.holes].some((corners) => sidesOf(corners).some((side) => toSide(at, side) < near)));
  }
  return { spaces, gaps, open };
}

function freeEdges(walls) {
  const nodes = nodeIndex();
  const edges = new Map();
  walls.forEach(({ corners, box }, at) => {
    const near = walls.filter((one, index) => index !== at && one.box[0] <= box[1] + TOUCH && one.box[1] >= box[0] - TOUCH && one.box[2] <= box[3] + TOUCH && one.box[3] >= box[2] - TOUCH);
    for (const [a, b] of sidesOf(corners)) {
      const length = distance(a, b);
      if (length < TOUCH) continue;
      const way = direction(a, b);
      const cuts = near.flatMap((one) => sidesOf(one.corners).flatMap((side) => cutsOf([a, b], length, way, side)));
      const stops = [0, ...cuts, length].sort((one, other) => one - other);
      for (let index = 1; index < stops.length; index += 1) {
        if (stops[index] - stops[index - 1] < 1e-7) continue;
        const outside = along(along(a, way, (stops[index] + stops[index - 1]) / 2), [way[1], -way[0]], PROBE);
        if (near.some((one) => isInside(outside, one.corners))) continue;
        const [from, to] = [nodes.of(along(a, way, stops[index])), nodes.of(along(a, way, stops[index - 1]))];
        if (from !== to) edges.set(`${from}>${to}`, [from, to]);
      }
    }
  });
  return { points: nodes.points, edges: [...edges.values()].filter(([from, to]) => !edges.has(`${to}>${from}`)) };
}

function cutsOf([a], length, way, [c, d]) {
  const side = minus(d, c);
  const slope = cross(way, side);
  const ends = [c, d].filter((corner) => Math.abs(cross(way, minus(corner, a))) < PROBE).map((corner) => (corner[0] - a[0]) * way[0] + (corner[1] - a[1]) * way[1]);
  if (Math.abs(slope) > 1e-9) {
    const share = cross(minus(c, a), way) / slope;
    if (share >= -1e-9 && share <= 1 + 1e-9) ends.push(cross(minus(c, a), side) / slope);
  }
  return ends.filter((at) => at > 0 && at < length);
}

function nodeIndex() {
  const [points, cells] = [[], new Map()];
  const of = (point) => {
    const [column, row] = point.map((one) => Math.floor(one / TOUCH));
    for (const x of [column - 1, column, column + 1]) for (const y of [row - 1, row, row + 1]) {
      const found = (cells.get(`${x},${y}`) ?? []).find((one) => distance(points[one], point) <= TOUCH);
      if (found !== undefined) return found;
    }
    points.push(point);
    cells.set(`${column},${row}`, [...(cells.get(`${column},${row}`) ?? []), points.length - 1]);
    return points.length - 1;
  };
  return { points, of };
}

function tracedLoops({ points, edges }) {
  const leaving = new Map();
  for (const edge of edges) leaving.set(edge[0], [...(leaving.get(edge[0]) ?? []), edge]);
  const [used, loops, open] = [new Set(), [], []];
  for (const first of edges) {
    if (used.has(first)) continue;
    const loop = [];
    let edge = first;
    while (edge && !used.has(edge)) {
      used.add(edge);
      loop.push(points[edge[0]]);
      const way = minus(points[edge[1]], points[edge[0]]);
      const turn = ([from, to]) => { const next = minus(points[to], points[from]); return Math.atan2(cross(way, next), way[0] * next[0] + way[1] * next[1]); };
      const isFree = (one) => one === first || !used.has(one);
      const end = points[edge[1]];
      const onward = (leaving.get(edge[1]) ?? []).filter(isFree);
      const beside = onward.length ? onward : edges.filter((one) => isFree(one) && distance(points[one[0]], end) <= 3 * TOUCH);
      edge = beside.sort((a, b) => turn(b) - turn(a))[0];
    }
    if (edge === first) loops.push(loop);
    else if (loop.some((corner) => distance(corner, loop[0]) > EMBED)) open.push(loop[0]);
  }
  return { loops, open };
}

function simplified(corners) {
  const kept = [...corners];
  for (let index = 0; index < kept.length && kept.length > 2; ) {
    const [before, after] = [kept.at(index - 1), kept[(index + 1) % kept.length]];
    if (toSide(kept[index], [before, after]) < PROBE) { kept.splice(index, 1); index = Math.max(0, index - 1); } else index += 1;
  }
  return kept;
}

/** Where a stamp stands well: the centre of gravity, or the place farthest from every wall when that lies too near one. */
export function middleOf({ corners, holes }) {
  const sides = [corners, ...holes].flatMap(sidesOf);
  const room = (point) => (isInside(point, corners) && !holes.some((hole) => isInside(point, hole)) ? Math.min(...sides.map((side) => toSide(point, side))) : 0);
  const area = signedArea(corners);
  const centre = [0, 1].map((axis) => sidesOf(corners).reduce((sum, [a, b]) => sum + (a[axis] + b[axis]) * cross(a, b), 0) / (6 * area));
  const [left, right, low, high] = boxOf(corners);
  let best = centre;
  for (let x = 1; x < 24; x += 1) for (let y = 1; y < 24; y += 1) {
    const point = [left + ((right - left) * x) / 24, low + ((high - low) * y) / 24];
    if (room(point) > room(best) + 1e-9) best = point;
  }
  return room(centre) >= 0.6 * room(best) ? centre : best;
}

export default async function () {
  const wall = (begin, end) => ({ guid: `${begin}>${end}`, ends: [begin, end], corners: footprint({ begin, end, thicknessAtBegin: 0.2, thicknessAtEnd: 0.2, offsetFromOutside: 0, flipped: true }) });
  return spacesBetween([wall([0, 0], [6, 0]), wall([6, 0], [6, 4]), wall([6, 4], [0, 4]), wall([0, 4], [0, 0]), wall([3, 0], [3, 3.74])]);
}
$f_dff244d0$, 'UTF8'), 16228, 'dff244d0ccf654adb446e19da29db10dc9ad7a52330b0f12c725d64368127271', true),
  ('scripts/sample-model.js', convert_to($f_bb273eed$const id = (letter, number) => `${letter}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const at = ([x, y]) => ({ x, y });
const wall = (number, begin, end, thickness) => ({ guid: id("B", number), type: "Wall", id: `W${number}`, details: { geometryType: "Straight", begCoordinate: at(begin), endCoordinate: at(end), begThickness: thickness, endThickness: thickness, offsetFromOutside: 0, flipped: true, bottomOffset: 0, height: 2.8 } });
const door = (number, owner, centerOffset) => ({ guid: id("C", number), type: "Door", id: "", details: { ownerElementId: { guid: id("B", owner) }, centerOffset, width: 0.9, height: 2.1 } });

/** Two rooms above a corridor that leads outside. */
export const sampleElements = () => [
  wall(1, [0, 0], [10, 0], 0.3), wall(2, [10, 0], [10, 7], 0.3), wall(3, [10, 7], [0, 7], 0.3), wall(4, [0, 7], [0, 0], 0.3),
  wall(5, [0, 2], [10, 2], 0.2), wall(6, [5, 2], [5, 7], 0.2), door(1, 1, 5), door(2, 5, 2.5), door(3, 5, 7.5),
];

const areaOf = (outline) => Math.abs(outline.reduce((sum, { x, y }, index) => { const next = outline[(index + 1) % outline.length]; return sum + x * next.y - next.x * y; }, 0)) / 2;
const netArea = ({ polygonOutline, holes = [] }) => areaOf(polygonOutline) - holes.reduce((sum, hole) => sum + areaOf(hole.polygonOutline), 0);

/** Answers like cad-read on a small model, to try the scripts without Archicad. */
export function sampleModel(elements = sampleElements(), stories = [{ index: 0, name: "Ground floor", level: 0 }]) {
  const byGuid = new Map(elements.map((one) => [one.guid, one]));
  const calls = {
    project_get_stories: () => ({ stories }),
    elements_get_element_table: ({ filter, offset, limit }) => {
      const found = elements.filter(({ type }) => filter.types.includes(type));
      return { rows: found.slice(offset, offset + limit).map(({ guid, type }) => [guid, type]), totalRowCount: found.length };
    },
    elements_get_details_of_elements: ({ elements: asked }) => ({ detailsOfElements: asked.map(({ elementId }) => byGuid.get(elementId.guid)).map(({ type, id: own, floorIndex = 0, details }) => ({ type, id: own, floorIndex, details })) }),
  };
  calls.elements_get_quantities_of_elements = ({ elements: asked }) => ({ quantitiesOfElements: asked.map(({ elementId }) => ({ quantities: { netArea: netArea(byGuid.get(elementId.guid).details) } })) });
  calls.ifc_get_ifc_type_of_elements = ({ elements: asked }) => ({ elementIFCTypes: asked.map(({ elementId }) => ({ elementId, ifcType: byGuid.get(elementId.guid).ifcType ?? "IfcBuildingElementProxy" })) });
  calls.elements_get3_d_geometry_of_elements = ({ elements: asked }) => ({ geometries3D: asked.map(({ elementId }) => ({ bodies: byGuid.get(elementId.guid).bodies ?? [] })) });
  return async ({ name, arguments: args }) => ({ answer: structuredClone(calls[name](args)), nextPageToken: null });
}

export default async function () {
  return { elements: sampleElements().length };
}
$f_bb273eed$, 'UTF8'), 2955, 'bb273eeda830a65e0a6bac6c3be8d1c15b936308f736c35619a2fbb38b0a141e', true),
  ('scripts/stamps.js', convert_to($f_3e713047$import { columnFootprint, distance, footprint, isInside, middleOf, overlap, sidesOf, slicedAt, spacesBetween, toSide } from "/workspace/skills/model-stamps/scripts/outline.js";
import { sampleModel } from "/workspace/skills/model-stamps/scripts/sample-model.js";

const BATCH = 500;
const SOLIDS = 50;
const IMPORTED = /^Ifc(Wall|CurtainWall|Column)/;
const FLOOR_PLAN = [{ databaseId: { guid: "d5d16dd4-093f-4674-895d-410d634d8c7e" } }];
const VISIBLE = ["IsVisibleByLayer", "IsVisibleByRenovation"];
const CUT_HEIGHT = 1;
const CURTAIN_WALL = 0.1;
const SAME_AREA = 0.002;
const SMALLEST_DIFFERENCE = 0.02;
const SAME_PLACE = 0.03;
const LARGE_JUMP = 0.25;

const point = ({ x, y }) => [x, y];
const xy = ([x, y]) => ({ x: Math.round(x * 1e5) / 1e5, y: Math.round(y * 1e5) / 1e5 });
const ids = (guids) => guids.map((guid) => ({ elementId: { guid } }));
const two = (number) => String(number).padStart(2, "0");
const uncounted = (corners) => (distance(corners[0], corners.at(-1)) < 1e-6 ? corners.slice(0, -1) : corners);

/**
 * The rooms of a story as its walls close them off, with their doors and what stands in them.
 * `read` takes the input of cad-read beside the project id and answers its result; `story` is the index of the story.
 */
export async function readRooms(read, { story }) {
  const { stories } = (await read({ view: "call", name: "project_get_stories", arguments: {} })).answer;
  const levels = new Map(stories.map(({ index, level }) => [index, level]));
  if (!levels.has(story)) throw new Error(`There is no story ${story}. The model has ${stories.map(({ index, name }) => `${index} (${name})`).join(", ")}.`);
  const seen = await listed(read, ["Wall", "CurtainWall", "Column", "Door", "Window", "Object", "Stair"], VISIBLE);
  const numbered = await listed(read, ["Zone", "Door"]);
  const elements = await detailed(read, [...new Set([...seen, ...numbered])]);
  const [visible, at] = [new Set(seen), levels.get(story) + CUT_HEIGHT];
  const drawn = elements.filter(({ guid }) => visible.has(guid));
  const here = (one) => one.floorIndex === story;

  const cut = drawn.filter(({ type, floorIndex, details }) => {
    if (type === "CurtainWall") return details.zCoordinate <= at && details.zCoordinate + (details.actualHeight ?? details.height) > at;
    const bottom = (levels.get(floorIndex) ?? 0) + (details.bottomOffset ?? 0);
    return (type === "Wall" || type === "Column") && bottom <= at && bottom + details.height > at;
  }).filter(({ type, details }) => (type === "Column" ? details.zoneRel !== "None" : (details.zoneRel ?? "Boundary") === "Boundary"));
  const imported = await importedWalls(read, [...drawn.filter(({ type }) => type === "Object").map(({ guid }) => guid), ...await listed(read, ["Morph"], VISIBLE)], at);
  cut.push(...imported.walls);
  const { spaces, open } = spacesBetween(cut.flatMap(bodiesOf));
  const zones = elements.filter((one) => one.type === "Zone" && here(one)).map(({ guid, details }) => ({ guid, number: details.numberStr, name: details.name, manual: details.isManual !== false, stampAt: details.stampPosition ? point(details.stampPosition) : null, corners: uncounted(details.polygonOutline.map(point)) }));
  const areas = await measuredAreas(read, zones.map(({ guid }) => guid));

  const rooms = spaces.sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]).map((space, index) => {
    const touching = cut.filter((wall) => bodiesOf(wall).some(({ corners }) => [space.corners, ...space.holes].some((edge) => edge.some((corner) => isInside(corner, corners) || sidesOf(corners).some((side) => toSide(corner, side) < 0.01)))));
    const check = [
      ...space.gaps.map(({ wall, width }) => ({ reason: "gap", wall, width: Math.round(width * 1000) / 1000 })),
      ...touching.flatMap((one) => { const reason = inexact(one); return reason ? [{ reason, [one.type === "Column" ? "column" : "wall"]: one.guid }] : []; }),
    ];
    return { key: `R${index + 1}`, area: Math.round(space.area * 100) / 100, at: space.at, corners: space.corners, holes: space.holes, stamps: [], doors: [], windows: 0, stairs: 0, inside: [], check };
  });
  const roomAt = (place) => rooms.find(({ corners, holes }) => isInside(place, corners) && !holes.some((hole) => isInside(place, hole)));
  const roomless = [];
  for (const { guid, number, name, manual, stampAt, corners } of zones) {
    const own = roomAt(middleOf({ corners, holes: [] }));
    const { net, outline } = areas.get(guid) ?? { net: areaOf(corners), outline: areaOf(corners) };
    if (own) own.stamps.push({ guid, number, name, manual, stampAt, corners, area: Math.round(net * 100) / 100, fits: [net, outline].some((area) => Math.abs(area - own.area) <= Math.max(SMALLEST_DIFFERENCE, SAME_AREA * area)) && distance(centroid(corners), centroid(own.corners)) <= SAME_PLACE });
    else roomless.push({ guid, number, name });
  }
  for (const { type, details } of drawn.filter(here)) {
    if (type !== "Object" && type !== "Stair") continue;
    const places = details.origin ? [point(details.origin)] : (details.baseLinePoints ?? []).map(point);
    const room = places.map(roomAt).find(Boolean);
    if (room && type === "Stair") room.stairs += 1;
    if (room && type === "Object" && details.libPart?.name) room.inside.push(details.libPart.name);
  }

  const wallOf = new Map(elements.map((one) => [one.guid.toUpperCase(), one]));
  const doors = [];
  for (const one of drawn.filter(here)) {
    if (one.type !== "Door" && one.type !== "Window") continue;
    const wall = wallOf.get(one.details.ownerElementId?.guid?.toUpperCase());
    const place = wall && placeIn(wall.details, one.details.centerOffset);
    const beside = place ? place.sides.map((side) => side.map(roomAt).find(Boolean) ?? null) : [];
    const found = [...new Set(beside.filter(Boolean))];
    if (one.type === "Window") for (const room of found) room.windows += 1;
    if (one.type === "Window") continue;
    doors.push({ guid: one.guid, id: one.id ?? "", at: place?.at ?? null, rooms: found.map(({ key }) => key), width: one.details.width, height: one.details.height });
    for (const room of found) room.doors.push(one.guid);
  }
  const elsewhere = elements.filter((one) => !here(one));
  return {
    story, rooms, doors, roomless, untraced: open.map(xy), unreadWalls: imported.open, stampsHidden: await hidesStamps(read),
    taken: { rooms: elements.filter(({ type }) => type === "Zone").map(({ details }) => details.numberStr).filter(Boolean), doors: elsewhere.filter(({ type }) => type === "Door").map(({ id }) => id).filter(Boolean) },
  };
}

/** What the model says of each room, short enough to read, without its outline. */
export function overview({ rooms, doors, roomless, untraced, unreadWalls, stampsHidden }) {
  const sides = new Map(doors.map((door) => [door.guid, door]));
  return {
    rooms: rooms.map(({ key, area, stamps, doors: own, windows, stairs, inside, check }) => ({
      key, area, windows,
      leadsTo: own.map((guid) => sides.get(guid).rooms.find((one) => one !== key) ?? "outside"),
      ...(stairs ? { stairs } : {}), ...(inside.length ? { inside } : {}), ...(check.length ? { check } : {}),
      ...(stamps.length ? { stamps: stamps.map(({ number, name, area: stamped, fits }) => ({ number, name, area: stamped, fits: fits && stamps.length === 1 })) } : {}),
    })),
    doors: doors.length, withoutRoom: doors.filter((door) => !door.rooms.length).map(({ guid }) => guid), roomless, untraced, unreadWalls, ...(stampsHidden ? { stampsHidden } : {}),
  };
}

/**
 * The change for cad-change that stamps the rooms and numbers the doors, with what it leaves out and why.
 * names           a name by room key; a room without one is left out
 * shared          the keys of the rooms no flat owns, such as stairwell and corridor. Leave it out in a building without flats
 * confirmed       the keys of rooms with something to check that the person agreed to
 * roomNumber      ({ unit, index, story }) => number; `unit` is null in a shared room. `doorNumber` gets { index, unit, story, door } and may answer null
 * firstUnit, firstDoor   where counting begins on this story
 * zone            settings for every new room, such as { favoriteName }
 * unitProperty    the key of the property that holds the flat, from cad-read `view: properties`; unitName ({ unit, story }) => its value.
 *                 It goes only to rooms that already stand in the model
 */
export function stampChange(plan, { names = {}, shared, confirmed = [], roomNumber, doorNumber, firstUnit = 1, firstDoor = 1, zone = {}, unitProperty, unitName = ({ unit }) => `Top ${two(unit)}` }) {
  const { story, rooms, doors, taken } = plan;
  const known = new Set(rooms.map(({ key }) => key));
  for (const key of [...Object.keys(names), ...(shared ?? []), ...confirmed]) if (!known.has(key)) throw new Error(`There is no room ${key} on this story.`);
  const walked = walk(plan, shared ?? [], Boolean(shared), firstUnit);
  const numberOf = roomNumber ?? (({ unit, index }) => (shared ? `${unit === null ? "A" : two(unit)}.${index}` : `${story}.${two(index)}`));

  const [stamped, left] = [[], []];
  for (const { room, unit, index } of walked) {
    const entry = { key: room.key, unit, name: names[room.key], number: numberOf({ unit, index, story }), area: room.area };
    const covering = rooms.filter((one) => one !== room).flatMap(({ stamps }) => stamps).find(({ corners }) => overlap(room.corners, corners));
    if (room.stamps.length) left.push({ key: room.key, reason: "has a stamp" });
    else if (covering) left.push({ key: room.key, reason: "still under the stamp of another room", stamp: covering.number });
    else if (!entry.name) left.push({ key: room.key, reason: "no name" });
    else if (room.check.length && !confirmed.includes(room.key)) left.push({ key: room.key, reason: "to check", check: room.check });
    else stamped.push({ ...entry, room });
  }
  const unitOf = new Map(walked.map(({ room, unit }) => [room.key, unit]));
  const orderOf = new Map(walked.map(({ room }, index) => [room.key, index]));
  const numberedDoors = doorNumber ? doorWalk(doors, orderOf).map((door, index) => {
    const unit = door.rooms.map((key) => unitOf.get(key)).find((one) => one !== null && one !== undefined) ?? null;
    return { ...door, unit, number: doorNumber({ index: firstDoor + index, unit, story, door }) };
  }).filter(({ number }) => number) : [];
  refuseTwice("rooms", stamped.map(({ number }) => number), taken.rooms);
  refuseTwice("doors", numberedDoors.map(({ number }) => number), taken.doors);

  const flats = unitProperty ? walked.filter(({ room, unit }) => unit !== null && room.stamps.length === 1).map(({ room, unit }) => ({ guid: room.stamps[0].guid, property: unitProperty, value: unitName({ unit, story }) })) : [];
  const steps = [
    { command: "elements_create_zones", params: { zonesData: stamped.map(({ name, number, room }) => ({ ...zone, name, numberStr: number, floorIndex: story, stampPosition: xy(room.at), geometry: polygonOf(room) })) } },
  ].filter(({ params }) => Object.values(params)[0].length);
  const properties = [...numberedDoors.filter(({ id, number }) => id !== number).map(({ guid, number }) => ({ guid, property: "General_ElementID", value: number })), ...flats];
  return {
    change: { ...(steps.length ? { steps } : {}), ...(properties.length ? { properties } : {}) },
    rooms: stamped.map(({ room, ...entry }) => entry),
    doors: numberedDoors.map(({ guid, id, number, rooms: beside }) => ({ guid, before: id, number, rooms: beside })),
    left,
  };
}

/**
 * The change for cad-change that lays the rooms already stamped along the walls as they stand now. Each keeps its
 * number, name and properties. `confirmed` as in stampChange; `left` says what it does not touch and why.
 */
export function followChange({ rooms }, { confirmed = [] } = {}) {
  const [moved, left] = [[], []];
  for (const room of rooms) {
    const [stamp] = room.stamps;
    if (!stamp || (room.stamps.length === 1 && stamp.fits)) continue;
    const entry = { key: room.key, number: stamp.number, name: stamp.name };
    const jump = Math.abs(room.area - stamp.area) > LARGE_JUMP * stamp.area ? [{ reason: "large jump", before: stamp.area, after: room.area }] : [];
    if (room.stamps.length > 1) left.push({ ...entry, reason: "several stamps", stamps: room.stamps.map(({ number, name }) => ({ number, name })) });
    else if (!stamp.manual) left.push({ ...entry, reason: "Archicad updates this room itself" });
    else if (room.check.length + jump.length && !confirmed.includes(room.key)) left.push({ ...entry, reason: "to check", check: [...jump, ...room.check] });
    else moved.push({ ...entry, before: stamp.area, after: room.area, room, stamp });
  }
  const [ordered, waiting] = [[], new Set(moved)];
  for (let next = true; next; ) {
    next = [...waiting].find(({ room }) => ![...waiting].some((other) => other.room !== room && overlap(room.corners, other.stamp.corners)));
    if (next) { ordered.push(next); waiting.delete(next); }
  }
  for (const { key, number, name } of waiting) left.push({ key, number, name, reason: "trades places with another room" });
  const zonesWithDetails = ordered.map(({ room, stamp }) => ({ elementId: { guid: stamp.guid }, geometry: polygonOf(room), ...(stamp.stampAt && isInside(stamp.stampAt, room.corners) && !room.holes.some((hole) => isInside(stamp.stampAt, hole)) ? {} : { stampPosition: xy(room.at) }) }));
  return {
    change: zonesWithDetails.length ? { steps: [{ command: "elements_modify_zones", params: { zonesWithDetails } }] } : {},
    rooms: ordered.map(({ room, stamp, ...entry }) => entry), left,
  };
}

const polygonOf = ({ corners, holes }) => ({ polygonCoordinates: corners.map(xy), ...(holes.length ? { holes: holes.map((hole) => ({ polygonOutline: hole.map(xy) })) } : {}) });

/** Flats clockwise around the shared rooms from the way into the building, and the rooms of each clockwise from its own door. */
function walk({ rooms, doors }, shared, hasUnits, firstUnit) {
  const byKey = new Map(rooms.map((room) => [room.key, room]));
  const owned = rooms.filter(({ key }) => !shared.includes(key));
  const groups = hasUnits ? groupsOf(owned, doors, byKey) : [owned];
  const common = shared.map((key) => byKey.get(key));
  const isEntrance = (group) => (door) => {
    const inside = door.rooms.filter((key) => group.some((room) => room.key === key));
    return door.at && inside.length === 1;
  };
  const wayIn = (group) => {
    const ways = doors.filter(isEntrance(group));
    return ways.find((door) => door.rooms.some((key) => shared.includes(key))) ?? ways.find((door) => door.rooms.length === 1) ?? ways[0];
  };
  const start = wayIn(common.length ? common : rooms)?.at;
  const centre = centreOf(common.length ? common : rooms);
  const ordered = groups.map((group) => ({ group, door: wayIn(group) })).sort((a, b) => clockwise(centre, start, a.door?.at ?? centreOf(a.group)) - clockwise(centre, start, b.door?.at ?? centreOf(b.group)));
  const around = (group, door) => {
    const first = group.find((room) => door?.rooms.includes(room.key));
    const rest = group.filter((room) => room !== first).sort((a, b) => clockwise(centreOf(group), door?.at, a.at) - clockwise(centreOf(group), door?.at, b.at));
    return first ? [first, ...rest] : rest;
  };
  return [
    ...ordered.flatMap(({ group, door }, unit) => around(group, door).map((room, index) => ({ room, unit: hasUnits ? firstUnit + unit : null, index: index + 1 }))),
    ...around(common, wayIn(common)).map((room, index) => ({ room, unit: null, index: index + 1 })),
  ];
}

function groupsOf(owned, doors, byKey) {
  const [open, groups] = [new Set(owned), []];
  for (const first of owned) {
    if (!open.delete(first)) continue;
    const group = [first];
    for (const room of group) for (const guid of room.doors) for (const key of doors.find((door) => door.guid === guid).rooms) if (open.delete(byKey.get(key))) group.push(byKey.get(key));
    groups.push(group);
  }
  return groups;
}

function doorWalk(doors, orderOf) {
  const place = (door) => Math.min(...door.rooms.map((key) => orderOf.get(key)), Infinity);
  const far = (door) => Math.max(...door.rooms.map((key) => orderOf.get(key)), -1);
  return doors.filter((door) => door.rooms.length).sort((a, b) => place(a) - place(b) || far(a) - far(b));
}

function clockwise(centre, start, place) {
  const angle = ([x, y]) => Math.atan2(y - centre[1], x - centre[0]);
  const turn = ((start ? angle(start) : Math.PI / 2) - angle(place)) % (2 * Math.PI);
  return turn < -1e-9 ? turn + 2 * Math.PI : Math.max(0, turn);
}

function centreOf(rooms) {
  const total = rooms.reduce((sum, { area }) => sum + area, 0);
  return [0, 1].map((axis) => rooms.reduce((sum, { at, area }) => sum + at[axis] * area, 0) / total);
}

function refuseTwice(what, given, taken) {
  const seen = new Set(taken);
  const twice = given.filter((number) => seen.size === seen.add(number).size);
  if (twice.length) throw new Error(`These numbers of ${what} would stand in the model twice: ${[...new Set(twice)].join(", ")}. Put the story or the flat into the number, or begin counting elsewhere.`);
}

const areaOf = (corners) => Math.abs(sidesOf(corners).reduce((sum, [a, b]) => sum + a[0] * b[1] - a[1] * b[0], 0)) / 2;

function centroid(corners) {
  const turning = sidesOf(corners).map(([a, b]) => [a, b, a[0] * b[1] - a[1] * b[0]]);
  const total = turning.reduce((sum, [, , cross]) => sum + cross, 0);
  return [0, 1].map((axis) => turning.reduce((sum, [a, b, cross]) => sum + (a[axis] + b[axis]) * cross, 0) / (3 * total));
}

/** Why the footprint worked out for an element may differ from the one drawn. */
function inexact({ type, details }) {
  if (type === "CurtainWall") return "curtain wall";
  if (type === "Column") return details.profileId ? "profiled column" : details.veneer?.thickness ? "clad column" : details.isSlanted ? "slanted column" : null;
  return details.arcAngle ? "curved wall" : details.geometryType === "Polygonal" ? "polygonal wall" : null;
}

function bodiesOf({ guid, type, details, outlines }) {
  if (outlines) return outlines.map((corners) => ({ guid, corners }));
  if (type === "Column") {
    const clad = 2 * (details.veneer?.thickness ?? 0);
    return [{ guid, corners: columnFootprint({ centre: point(details.origin), width: details.width + clad, depth: details.depth + clad, angle: details.axisRotationAngle, round: details.circleBased }) }];
  }
  if (type === "CurtainWall") {
    const line = (details.referenceLine ?? []).map(point);
    return line.slice(1).map((end, index) => ({ guid, ends: [line[index], end], corners: footprint({ begin: line[index], end, thicknessAtBegin: CURTAIN_WALL, thicknessAtEnd: CURTAIN_WALL, offsetFromOutside: CURTAIN_WALL / 2, flipped: true }) }));
  }
  if (details.geometryType === "Polygonal") return [{ guid, corners: uncounted(details.polygonOutline.map(point)) }];
  const [begin, end] = [point(details.begCoordinate), point(details.endCoordinate)];
  if (distance(begin, end) < 0.001 || !details.begThickness) return [];
  return [{ guid, ...(details.arcAngle ? {} : { ends: [begin, end] }), corners: footprint({ begin, end, thicknessAtBegin: details.begThickness, thicknessAtEnd: details.endThickness ?? details.begThickness, offsetFromOutside: details.offsetFromOutside ?? 0, flipped: details.flipped, arcAngle: details.arcAngle }) }];
}

/** Where an opening sits in its wall, and points on both sides of it, ever farther away. */
function placeIn(wall, offset) {
  if (wall.geometryType === "Polygonal" || !Number.isFinite(offset)) return null;
  const [begin, end] = [point(wall.begCoordinate), point(wall.endCoordinate)];
  const length = distance(begin, end);
  let [at, normal] = [begin.map((one, axis) => one + ((end[axis] - one) * offset) / length), [-(end[1] - begin[1]) / length, (end[0] - begin[0]) / length]];
  if (wall.arcAngle) {
    const radius = length / 2 / Math.sin(Math.abs(wall.arcAngle) / 2);
    const turn = Math.sign(wall.arcAngle);
    const middle = begin.map((one, axis) => (one + end[axis]) / 2 + normal[axis] * turn * radius * Math.cos(wall.arcAngle / 2));
    const angle = Math.atan2(begin[1] - middle[1], begin[0] - middle[0]) + (turn * offset) / radius;
    normal = [Math.cos(angle), Math.sin(angle)];
    at = middle.map((one, axis) => one + normal[axis] * radius);
  }
  const reach = (wall.begThickness ?? 0) + 0.3;
  const sides = [1, -1].map((side) => Array.from({ length: Math.ceil(reach / 0.05) }, (_, index) => at.map((one, axis) => one + normal[axis] * side * 0.05 * (index + 1))));
  return { at, sides };
}

async function listed(read, types, filters) {
  const guids = [];
  for (let total = 1; guids.length < total; ) {
    const { answer } = await read({ view: "call", name: "elements_get_element_table", arguments: { columns: [{ field: "ElementType" }], databases: FLOOR_PLAN, filter: { types }, ...(filters ? { filters } : {}), offset: guids.length, limit: 5000 } });
    total = answer.rows.length ? answer.totalRowCount : 0;
    guids.push(...answer.rows.map(([guid]) => guid));
  }
  return guids;
}

/** Whether the plan in front of the person shows no stamp text. Only a hint: a window without such options has none to give. */
const hidesStamps = (read) => read({ view: "call", name: "navigator_get_view_options", arguments: {} }).then(({ answer }) => answer.viewOptions?.modelViewOptions?.zoneHideZoneStamp === true, () => false);

/** Walls and columns that came in from an IFC file as an object or a morph, cut at `height`; `open` are those without a closed solid. Archicad cuts such a solid to nothing without an error, so it is cut here. */
async function importedWalls(read, guids, height) {
  const found = [];
  for (let start = 0; start < guids.length; start += BATCH) {
    const { elementIFCTypes } = (await read({ view: "call", name: "ifc_get_ifc_type_of_elements", arguments: { elements: ids(guids.slice(start, start + BATCH)) } })).answer;
    elementIFCTypes.forEach(({ ifcType }, index) => { if (IMPORTED.test(ifcType ?? "")) found.push(guids[start + index]); });
  }
  const [walls, open] = [[], []];
  for (let start = 0; start < found.length; start += SOLIDS) {
    const part = found.slice(start, start + SOLIDS);
    const input = { view: "call", name: "elements_get3_d_geometry_of_elements", arguments: { elements: ids(part) } };
    const solids = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      solids.push(...page.answer.geometries3D);
      if (!page.nextPageToken) break;
    }
    if (solids.length !== part.length) throw new Error(`Archicad gave the solids of ${solids.length} of ${part.length} imported walls: rooms without them could be wrong.`);
    solids.forEach(({ bodies = [] }, index) => {
      const cuts = bodies.map((body) => slicedAt(body, height));
      const outlines = cuts.filter(Boolean).flat();
      if (!bodies.length || cuts.includes(null)) open.push(part[index]);
      if (outlines.length) walls.push({ guid: part[index], type: "Object", details: {}, outlines });
    });
  }
  return { walls, open };
}

async function measuredAreas(read, guids) {
  const areas = new Map();
  for (let start = 0; start < guids.length; start += BATCH) {
    const part = guids.slice(start, start + BATCH);
    const input = { view: "call", name: "elements_get_quantities_of_elements", arguments: { elements: ids(part) } };
    const found = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      found.push(...page.answer.quantitiesOfElements);
      if (!page.nextPageToken) break;
    }
    if (found.length !== part.length) throw new Error(`Archicad measured ${found.length} of ${part.length} rooms.`);
    found.forEach((one, index) => { const { netArea, area } = one.quantities ?? {}; if (Number.isFinite(netArea)) areas.set(part[index], { net: netArea, outline: area ?? netArea }); });
  }
  return areas;
}

async function detailed(read, guids) {
  const elements = [];
  for (let start = 0; start < guids.length; start += BATCH) {
    const part = guids.slice(start, start + BATCH);
    const input = { view: "call", name: "elements_get_details_of_elements", arguments: { elements: ids(part), fields: ["type", "id", "floorIndex", "details"] } };
    const found = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      found.push(...page.answer.detailsOfElements);
      if (!page.nextPageToken) break;
    }
    if (found.length !== part.length) throw new Error(`Archicad described ${found.length} of ${part.length} elements: rooms from them could be wrong.`);
    found.forEach((one, index) => {
      if (!one.details || one.details.error) throw new Error(`Archicad could not describe the element ${part[index]}: rooms without it could be wrong.`);
      elements.push({ guid: part[index], ...one });
    });
  }
  return elements;
}

export default async function () {
  const plan = await readRooms(sampleModel(), { story: 0 });
  const names = { R1: "Room", R2: "Room", R3: "Corridor" };
  return { overview: overview(plan), ...stampChange(plan, { names, shared: ["R3"], doorNumber: ({ index }) => `D-${two(index)}` }) };
}
$f_3e713047$, 'UTF8'), 25294, '3e71304780a428325b26dae4c42ade59fc41b83387400b75a53cd2e5728d5ab6', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'model-stamps'
  AND "platform_skills"."revision" = 'ec3ca7816ba8098fcd8785d9276bb132d33e45a691914ec18f58c4ca8142bfcc'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'model-stamps' AND "created_by" = 'migration' AND "revision" = 'ec3ca7816ba8098fcd8785d9276bb132d33e45a691914ec18f58c4ca8142bfcc'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id");

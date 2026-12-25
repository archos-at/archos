import { car, tree } from './section-furniture';
import { CEILING_DG, CEILING_FROM, CEILING_TO, DEPTH, EDGE, FIRE_WALL_TOP, type Flight, flights, FLOOR, GRAIN, MIDDLE, ROOF, roofTop, roofUnder, SLAB, STAIR_DEPTH, STOREYS, X } from './section-measures';
import { dashed, type Ink, insulation, line, Pen, type Point, poly, rect, shape } from './section-pen';
import { attic, bath, bedroom, garage, hall, interior, living, lobby, office, roomOutline, storage, store } from './section-rooms';
import { box, panel, pathOf, project, solid, Space, type Vec } from './section-space';

const flightOutline = ({ profile, riser }: Flight): Point[] => {
  const [first, last] = [profile[0], profile[profile.length - 1]];
  return [...profile, [last[0], last[1] - riser - 0.18], [first[0], first[1] - 0.2]];
};

function stairwell(): Space {
  const { cut, seen, wall } = STAIR_DEPTH;
  const space = interior(roomOutline(X.stair1, FLOOR.kg, X.lift0, CEILING_DG), wall);
  for (const flight of flights().filter(({ cut }) => !cut)) {
    solid(space, flightOutline(flight), seen[0], seen[1], EDGE);
    const nosing = (point: Point, z: number): Vec => [point[0], point[1] + 0.95, z];
    const [first, last] = [flight.profile[1], flight.profile[flight.profile.length - 1]];
    space.line(EDGE, nosing(first, seen[0] + 0.04), nosing(last, seen[0] + 0.04));
    for (const point of [first, last]) space.line(GRAIN, [point[0], point[1], seen[0] + 0.04], nosing(point, seen[0] + 0.04));
  }
  for (const { floor, height } of STOREYS) {
    const half = floor + height / 2;
    box(space, X.stair1, half - 0.22, X.half, half, 0, wall, EDGE);
  }
  for (const level of [FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg]) box(space, X.landing, level - SLAB.total, X.lift0, level, 0, wall, EDGE);
  for (const flight of flights().filter(({ cut }) => cut)) {
    solid(space, flightOutline(flight), cut[0], cut[1], EDGE);
  }
  space.line(EDGE, [X.landing, FLOOR.dg + 0.95, 0.05], [X.landing, FLOOR.dg + 0.95, wall]);
  return space;
}

const LIFT = { pit: FLOOR.kg - 1.2, top: FLOOR.dg + 3.4, back: 1.9 } as const;

function liftShaft(): Space {
  const space = interior(roomOutline(X.shaft0, LIFT.pit, X.shaft1, LIFT.top), LIFT.back);
  for (const x of [10.95, 12.25]) space.line(GRAIN, [x, LIFT.pit, LIFT.back], [x, LIFT.top, LIFT.back]);
  box(space, 12.1, FLOOR.og1 + 0.6, 12.4, FLOOR.og1 + 1.8, 1.5, 1.85, EDGE);
  const cabin = { x0: 10.9, x1: 12.3, h0: FLOOR.og2, h1: FLOOR.og2 + 2.35 };
  for (const x of [11.55, 11.65]) space.line(GRAIN, [x, cabin.h1, 0.9], [x, LIFT.top - 0.3, 0.9]);
  space.line(GRAIN, [12.25, FLOOR.og1 + 1.8, 1.67], [12.25, LIFT.top - 0.3, 1.67]);
  box(space, cabin.x0, cabin.h0, cabin.x1, cabin.h1, 0.15, 1.65, EDGE);
  space.stroke(GRAIN, panel(cabin.x0 + 0.1, cabin.h0 + 0.1, cabin.x1 - 0.1, cabin.h1 - 0.15, 0.15), true);
  space.line(GRAIN, [cabin.x0 + 0.1, cabin.h0 + 1.0, 0.15], [cabin.x1 - 0.1, cabin.h0 + 1.0, 0.15]);
  return space;
}

export const TERRACE = { from: 23.2, unit: 3.75, z: 7.2, depth: 9, eave: 5.8, ridge: 8.4 } as const;

export function terraceUnit(i: number): { front: Point[]; roof: Point[] } {
  const { from, unit, z, depth, eave, ridge } = TERRACE;
  const [x0, x1] = [from + i * unit, from + (i + 1) * unit];
  return {
    front: panel(x0, 0, x1, eave, z),
    roof: ([[x0, eave, z], [x1, eave, z], [x1, ridge, z + depth / 2], [x0, ridge, z + depth / 2]] as const).map((p) => project(p)),
  };
}

function terrace(space: Space) {
  const { from, unit, z, depth, eave, ridge } = TERRACE;
  const to = from + 3 * unit;
  const ink: Ink = 'faint';
  space.hide3([from, 0, z], [from, 0, z + depth], [from, eave, z + depth], [from, ridge, z + depth / 2], [from, eave, z]);
  space.loop(ink, [from, 0, z], [from, 0, z + depth], [from, eave, z + depth], [from, ridge, z + depth / 2], [from, eave, z]);
  space.hide3([from - 0.3, eave - 0.15, z - 0.3], [to + 0.3, eave - 0.15, z - 0.3], [to + 0.3, ridge + 0.1, z + depth / 2], [from - 0.3, ridge + 0.1, z + depth / 2]);
  space.loop(ink, [from - 0.3, eave - 0.15, z - 0.3], [to + 0.3, eave - 0.15, z - 0.3], [to + 0.3, ridge + 0.1, z + depth / 2], [from - 0.3, ridge + 0.1, z + depth / 2]);
  space.line(ink, [from - 0.3, eave, z - 0.3], [to + 0.3, eave, z - 0.3]);
  space.hide3([from, 0, z], [to, 0, z], [to, eave - 0.15, z], [from, eave - 0.15, z]);
  space.loop(ink, [from, 0, z], [to, 0, z], [to, eave - 0.15, z], [from, eave - 0.15, z]);
  for (let i = 0; i < 3; i++) {
    const x = from + i * unit;
    if (i) space.line(ink, [x, 0, z], [x, eave - 0.15, z]), space.line(ink, [x, eave - 0.15, z - 0.3], [x, ridge + 0.1, z + depth / 2]);
    const door = (d: number) => [x + 0.5 + d, 0, z] as Vec;
    space.line(ink, door(0), [x + 0.5, 2.2, z], [x + 1.5, 2.2, z], door(1));
    space.line(ink, [x + 0.62, 0.1, z], [x + 0.62, 2.08, z], [x + 1.38, 2.08, z], [x + 1.38, 0.1, z]);
    space.line(ink, [x + 0.35, 2.45, z - 0.9], [x + 1.65, 2.45, z - 0.9]);
    space.line(ink, [x + 0.4, 2.45, z - 0.9], [x + 0.4, 2.45, z]);
    space.loop(ink, [x + 2.0, 0.9, z], [x + 3.35, 0.9, z], [x + 3.35, 2.2, z], [x + 2.0, 2.2, z]);
    space.line(ink, [x + 2.67, 0.9, z], [x + 2.67, 2.2, z]);
    for (const dx of [0.5, 2.0]) {
      space.loop(ink, [x + dx, 3.3, z], [x + dx + 1.25, 3.3, z], [x + dx + 1.25, 4.7, z], [x + dx, 4.7, z]);
      space.line(ink, [x + dx + 0.62, 3.3, z], [x + dx + 0.62, 4.7, z]);
    }
    space.hide3([x + 2.6, ridge - 0.6, z + depth / 2 - 0.4], [x + 3.05, ridge - 0.6, z + depth / 2 - 0.4], [x + 3.05, ridge + 0.75, z + depth / 2 - 0.4], [x + 2.6, ridge + 0.75, z + depth / 2 - 0.4]);
    space.loop(ink, [x + 2.6, ridge - 0.25, z + depth / 2 - 0.4], [x + 3.05, ridge - 0.25, z + depth / 2 - 0.4], [x + 3.05, ridge + 0.75, z + depth / 2 - 0.4], [x + 2.6, ridge + 0.75, z + depth / 2 - 0.4]);
  }
}

export const CARPORT = { from: 23.8, to: 29.6, top: 2.66, depth: 3.2 } as const;

function carport(space: Space) {
  const { from, to, top, depth } = CARPORT;
  for (const x of [from + 0.35, to - 0.47]) box(space, x, 0, x + 0.12, top - 0.24, depth - 0.4, depth - 0.28, EDGE);
  car(space, 24.55, 0, 0.45);
  solid(space, [[from, top - 0.2], [to, top - 0.28], [to, top - 0.06], [from, top]], 0, depth, EDGE);
}

function balconies(space: Space) {
  const reach = 2.6;
  for (const floor of [FLOOR.og1, FLOOR.og2]) {
    solid(space, [[X.east, floor - 0.36], [X.balcony, floor - 0.36], [X.balcony, floor - 0.02], [X.east, floor - 0.02]], 0, reach, EDGE);
    const rail = floor + 1.0;
    space.line(EDGE, [22.06, rail, 0], [22.06, rail, reach - 0.04], [X.east, rail, reach - 0.04]);
    space.line(GRAIN, [22.06, floor + 0.08, 0], [22.06, floor + 0.08, reach - 0.04], [X.east, floor + 0.08, reach - 0.04]);
    for (let z = 0.12; z < reach - 0.05; z += 0.12) space.line(GRAIN, [22.06, floor + 0.08, z], [22.06, rail, z]);
    for (let x = 22.06 - 0.12; x > X.east; x -= 0.12) space.line(GRAIN, [x, floor + 0.08, reach - 0.04], [x, rail, reach - 0.04]);
  }
  solid(space, [[X.east, 2.72], [22.1, 2.72], [22.1, 2.86], [X.east, 2.86]], 0, 1.6, EDGE);
  const eave = X.east + ROOF.overhang;
  solid(space, [[X.east, roofUnder(X.east)], [eave, roofUnder(eave)], [eave, roofTop(eave)], [X.east, roofTop(X.east)]], 0, DEPTH.building + DEPTH.wall + ROOF.overhang, EDGE);
}

function outside(furnished: boolean): Space {
  const space = new Space([[X.east, -0.12], [44, -0.12], [44, 19.5], [X.east, 19.5]]);
  const far = 60;
  space.line(GRAIN, [35.95, 0, 0], [35.95, 0, far]);
  space.line(GRAIN, [36, -0.12, 0], [36, -0.12, far]);
  for (let z = 0; z < far; z += 4.5) space.line(GRAIN, [39.6, -0.12, z], [39.6, -0.12, z + 2.2]);
  for (let z = 0; z <= 16; z += 2) space.line(GRAIN, [X.boundary, 0, z], [X.boundary, 1.1, z]);
  space.line(EDGE, [X.boundary, 1.1, 0], [X.boundary, 1.1, 16]);
  space.line(GRAIN, [X.boundary, 0.15, 0], [X.boundary, 0.15, 16]);
  terrace(space);
  space.line(GRAIN, [X.east, 0, 5.6], [33.2, 0, 5.6]);
  for (let x = 22.4; x < X.boundary; x += 0.9) space.line(GRAIN, [x, 0, 0], [x, 0, 1.6]);
  space.line(GRAIN, [X.east, 0, 1.6], [X.boundary, 0, 1.6]);
  space.line(EDGE, [35.4, 0, 2.5], [35.4, 5.6, 2.5], [35.9, 5.75, 2.5]);
  box(space, 35.75, 5.6, 36.45, 5.72, 2.4, 2.6, EDGE);
  if (furnished) {
    tree(space, 32.2, 0, 3.6, 8.2, 8);
    carport(space);
  }
  balconies(space);
  return space;
}

function slabs(pen: Pen) {
  const floorAt = (level: number, x0: number, x1: number) => {
    pen.draw('poche', rect(x0, level - SLAB.total, x1, level - SLAB.buildUp));
    pen.draw('line', line(x0, level, x1, level));
    pen.draw('thin', line(x0, level - 0.07, x1, level - 0.07));
  };
  for (const level of [FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg]) {
    floorAt(level, X.fireInner, X.stair0);
    floorAt(level, X.landing, X.lift0);
    floorAt(level, X.lift1, X.east0);
  }
  pen.draw('thin', insulation(X.fireInner, -0.54, X.stair0, -0.4), insulation(X.lift1, -0.54, X.east0, -0.4));
}

function cellar(pen: Pen) {
  const bottom = FLOOR.kg - 0.45;
  pen.draw('poche', rect(X.west, bottom, X.shaft0, FLOOR.kg - 0.1), rect(X.shaft1, bottom, X.east, FLOOR.kg - 0.1));
  pen.draw('line', line(X.fireInner, FLOOR.kg, X.lift0, FLOOR.kg), line(X.lift1, FLOOR.kg, X.east0, FLOOR.kg));
  pen.draw('poche', rect(X.west, FLOOR.kg - 0.1, X.fireInner, -0.4), rect(X.east0, FLOOR.kg - 0.1, 20.5, -0.4));
  pen.draw('thin', insulation(20.5, FLOOR.kg - 0.45, X.east, -0.02));
  pen.draw('line', line(X.east, FLOOR.kg - 0.45, X.east, 0));
}

function stairCut(pen: Pen) {
  for (const flight of flights().filter(({ cut }) => cut)) pen.draw('poche', shape(flightOutline(flight)));
  for (const { floor, height } of STOREYS) {
    const half = floor + height / 2;
    pen.draw('poche', rect(X.stair1, half - 0.22, X.half, half));
  }
}

function liftCut(pen: Pen) {
  const { pit, top } = LIFT;
  pen.draw('poche', rect(X.lift0, pit - 0.3, X.lift1, pit), rect(X.lift0, pit, X.shaft0, FLOOR.kg - 0.45), rect(X.shaft1, pit, X.lift1, top), rect(X.lift0, top, X.lift1, top + 0.22));
  let above = FLOOR.kg - 0.45;
  for (const floor of [FLOOR.kg, FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg]) {
    pen.draw('poche', rect(X.lift0, above, X.shaft0, floor));
    pen.draw('thin', line(X.lift0 + 0.06, floor, X.lift0 + 0.06, floor + 2.2), line(X.shaft0 - 0.04, floor, X.shaft0 - 0.04, floor + 2.2));
    above = floor + 2.2;
  }
  pen.draw('poche', rect(X.lift0, above, X.shaft0, top));
}

function walls(pen: Pen) {
  pen.draw('poche', rect(X.west, -0.4, X.fireInner, FIRE_WALL_TOP));
  pen.draw('line', rect(-0.06, FIRE_WALL_TOP, X.fireInner + 0.06, FIRE_WALL_TOP + 0.08));
  for (const { floor, height } of STOREYS.slice(0, 3)) {
    pen.draw('poche', rect(X.stair0, floor - (floor < 0 ? 0 : SLAB.total), X.stair1, floor + height - SLAB.total));
  }
  pen.draw('poche', rect(X.stair0, FLOOR.og2 - SLAB.total, X.stair1, FLOOR.dg - SLAB.total), rect(X.stair0, FLOOR.dg - SLAB.total, X.stair1, roofUnder(X.stair0)));
  for (const floor of [FLOOR.og1, FLOOR.og2]) {
    for (const x of [X.room1, X.store1, X.hall1]) pen.draw('poche', rect(x, floor, x + 0.12, floor + 3.06 - SLAB.total));
  }
  pen.draw('poche', rect(X.room1, FLOOR.dg, X.bath0, roofUnder(X.room1)), rect(X.hall1, FLOOR.dg, X.living0, CEILING_DG), rect(X.lift1, FLOOR.dg, X.lift1 + 0.12, CEILING_DG));
  pen.draw('poche', rect(X.stair0, FLOOR.kg - 0.45, X.stair1, FLOOR.kg), rect(X.lift1, FLOOR.kg, X.lift1 + 0.12, -0.4));
}

export const WINDOWS_EAST = [
  { floor: FLOOR.eg, head: 2.4 },
  { floor: FLOOR.og1, head: 2.3 },
  { floor: FLOOR.og2, head: 2.3 },
] as const;

function eastWall(pen: Pen) {
  const segments: [number, number][] = [[-0.4, 0]];
  let from = 0;
  for (const { floor, head } of WINDOWS_EAST) {
    if (floor > from) segments.push([from, floor]);
    from = floor + head;
  }
  segments.push([from, roofUnder(X.east0 + 0.25)]);
  for (const [h0, h1] of segments) {
    pen.draw('poche', rect(X.east0, h0, 20.45, h1));
    if (h1 - h0 > 0.3) pen.draw('thin', insulation(20.45, h0, 20.63, h1, 0.2));
    pen.draw('line', line(X.east, h0, X.east, h1));
  }
  for (const { floor, head } of WINDOWS_EAST) {
    const [lo, hi] = [floor + 0.02, floor + head];
    pen.draw('line', rect(20.36, lo, 20.45, hi), line(X.east0, hi, X.east, hi), line(X.east0, floor, X.east, floor));
    pen.draw('poche', rect(20.36, lo, 20.45, lo + 0.09), rect(20.36, hi - 0.09, 20.45, hi));
    pen.draw('thin', line(20.39, lo + 0.08, 20.39, hi - 0.08), line(20.42, lo + 0.08, 20.42, hi - 0.08), line(20.45, hi - 0.02, 20.65, hi - 0.02));
  }
}

function balconyCut(pen: Pen) {
  for (const floor of [FLOOR.og1, FLOOR.og2]) {
    pen.draw('poche', rect(20.68, floor - 0.36, X.balcony, floor - 0.14));
    pen.draw('line', line(20.65, floor - 0.02, X.balcony, floor - 0.02), line(X.balcony, floor - 0.14, X.balcony, floor - 0.02));
    pen.draw('thin', insulation(20.63, floor - 0.36, 20.69, floor - 0.14, 0.07));
    pen.draw('poche', rect(22.03, floor - 0.02, 22.08, floor + 0.94), rect(21.96, floor + 0.94, 22.14, floor + 1.0));
  }
  pen.draw('poche', rect(X.east, 2.72, 22.1, 2.86));
}

export const ROOF_LAYERS = { deck: 0.2, insulation: 0.4, boarding: 0.42 } as const;

function roofCut(pen: Pen) {
  const west = X.west + 0.3;
  const east = X.east + ROOF.overhang;
  const along = (lift: number): Point[] => [[west, roofUnder(west) + lift], [MIDDLE, roofUnder(MIDDLE) + lift], [east, roofUnder(east) + lift]];
  pen.draw('poche', shape([...along(0), ...along(ROOF_LAYERS.deck).reverse()]));
  const zigzag: Point[] = [];
  for (let x = west + 0.05, i = 0; x < east - 0.05; x += 0.2, i++) zigzag.push([x, roofUnder(x) + (i % 2 ? ROOF_LAYERS.insulation - 0.01 : ROOF_LAYERS.deck + 0.01)]);
  pen.draw('thin', poly(zigzag));
  pen.draw('line', poly(along(ROOF_LAYERS.boarding)));
  pen.draw('cut', poly(along(ROOF.thickness)), line(east, roofUnder(east), east, roofTop(east)));
  pen.draw('poche', rect(CEILING_FROM, CEILING_DG, X.lift0, CEILING_DG + 0.2), rect(X.lift1, CEILING_DG, CEILING_TO, CEILING_DG + 0.2));
  pen.draw('thin', insulation(CEILING_FROM, CEILING_DG + 0.2, X.lift0, CEILING_DG + 0.42), insulation(X.lift1, CEILING_DG + 0.2, CEILING_TO, CEILING_DG + 0.42));
  pen.draw('line', shape([[east - 0.06, roofTop(east) - 0.08], [east + 0.14, roofTop(east) - 0.08], [east + 0.1, roofTop(east) - 0.24], [east - 0.06, roofTop(east) - 0.24]]));
}

function carportCut(pen: Pen) {
  const { from, to, top } = CARPORT;
  pen.draw('poche', shape([[from, top - 0.2], [to, top - 0.28], [to, top - 0.06], [from, top]]));
}

function neighbour(pen: Pen) {
  const edge = -5.2;
  for (const h of [FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg]) pen.draw('faint', rect(edge, h - 0.35, -0.02, h));
  pen.draw('faint', line(edge, FLOOR.kg, -0.02, FLOOR.kg), line(edge, FLOOR.kg - 0.45, -0.02, FLOOR.kg - 0.45));
  pen.draw('faint', poly([[-0.02, roofTop(0.3)], [edge, roofTop(0.3) + 2.5]]), poly([[-0.02, roofTop(0.3) - 0.4], [edge, roofTop(0.3) + 2.1]]));
  const breakLine: Point[] = [[edge, FLOOR.kg - 0.8], [edge, 4.6], [edge - 0.25, 4.85], [edge + 0.25, 5.15], [edge, 5.4], [edge, roofTop(0.3) + 2.9]];
  pen.draw('faint', poly(breakLine));
}

function ground(pen: Pen) {
  pen.draw('cut', line(-7, 0, X.west, 0), line(X.east, 0, X.boundary, 0));
  pen.draw('cut', poly([[X.boundary, 0], [35.95, 0], [36, -0.12], [44, -0.12]]));
  const earth = (x0: number, x1: number, h: number) => {
    for (let x = x0; x < x1; x += 0.9) {
      for (let k = 0; k < 3; k++) pen.draw('thin', line(x + k * 0.16, h - 0.12, x + k * 0.16 - 0.3, h - 0.46));
    }
  };
  earth(-6.6, -5.4, 0);
  earth(21.1, 43.6, -0.18);
  earth(0.4, 10, FLOOR.kg - 0.45);
  earth(13, 20.4, FLOOR.kg - 0.45);
  for (let h = -0.7; h > -3.4; h -= 0.75) for (let k = 0; k < 3; k++) pen.draw('thin', line(20.75 + k * 0.14, h, 21.05 + k * 0.14, h + 0.3));
  pen.draw('line', line(X.boundary, 0, X.boundary, 1.1));
  pen.draw('thin', dashed([X.boundary, -1.4], [X.boundary, 0], 0.3, 0.12), dashed([X.boundary, 1.3], [X.boundary, 3.4], 0.3, 0.12));
}

export function spaces({ courtyard = true } = {}): Space[] {
  return [
    storage(),
    garage(),
    office(),
    lobby(),
    stairwell(),
    liftShaft(),
    ...[FLOOR.og1, FLOOR.og2].flatMap((floor, i) => [bedroom(floor), bath(floor), store(floor), hall(floor), living(floor, i ? 'table' : 'sofa')]),
    ...attic(),
    outside(courtyard),
  ];
}

export function houseLayers({ courtyard = true } = {}) {
  const pen = new Pen();
  const lines = spaces({ courtyard }).flatMap((space) => space.lines());
  for (const ink of ['faint', 'thin', 'line'] as const) pen.draw(ink, pathOf(lines.filter((segment) => segment.ink === ink)));
  neighbour(pen);
  ground(pen);
  cellar(pen);
  slabs(pen);
  walls(pen);
  eastWall(pen);
  stairCut(pen);
  liftCut(pen);
  roofCut(pen);
  balconyCut(pen);
  if (courtyard) carportCut(pen);
  return pen.done();
}

export const HOUSE_BOUNDS = { x0: -7, h0: -5.6, x1: 44, h1: 19 } as const;

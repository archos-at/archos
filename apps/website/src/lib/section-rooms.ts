import { bed, bookshelf, car, chair, cupboard, kitchen, pendant, plant, sofa, table } from './section-furniture';
import { CEILING_DG, CEILING_FROM, CEILING_TO, DEPTH, EAVE_INNER, EDGE, FLOOR, GRAIN, MIDDLE, ROOF, roofUnder, SLAB, X } from './section-measures';
import type { Point } from './section-pen';
import { box, panel, project, sidePanel, solid, Space, type Vec } from './section-space';

export function interior(outline: Point[], depth: number): Space {
  const space = new Space(outline);
  space.stroke(EDGE, outline.map(([x, h]) => project([x, h, depth])), true);
  for (const [x, h] of outline) space.line(EDGE, [x, h, 0], [x, h, depth]);
  return space;
}

export const roomOutline = (x0: number, h0: number, x1: number, h1: number): Point[] => [[x0, h0], [x1, h0], [x1, h1], [x0, h1]];

function boards(space: Space, x0: number, x1: number, floor: number, z1: number, pitch = 0.17) {
  for (let x = x0 + pitch; x < x1 - 0.02; x += pitch) space.line(GRAIN, [x, floor, 0], [x, floor, z1]);
}

function tilesBack(space: Space, x0: number, x1: number, h0: number, h1: number, z: number, size = 0.3) {
  for (let x = x0 + size; x < x1 - 0.02; x += size) space.line(GRAIN, [x, h0, z], [x, h1, z]);
  for (let h = h0 + size; h < h1 + 0.01; h += size) space.line(GRAIN, [x0, h, z], [x1, h, z]);
}

function tilesSide(space: Space, x: number, h0: number, h1: number, z0: number, z1: number, size = 0.3) {
  for (let z = z0 + size; z < z1 - 0.02; z += size) space.line(GRAIN, [x, h0, z], [x, h1, z]);
  for (let h = h0 + size; h < h1 + 0.01; h += size) space.line(GRAIN, [x, h, z0], [x, h, z1]);
}

function backWindow(space: Space, x0: number, x1: number, sill: number, head: number, z: number, parts = 2) {
  space.stroke(EDGE, panel(x0, sill, x1, head, z), true);
  space.stroke(EDGE, panel(x0 + 0.06, sill + 0.06, x1 - 0.06, head - 0.06, z + 0.06), true);
  for (let i = 1; i < parts; i++) {
    const x = x0 + ((x1 - x0) * i) / parts;
    space.line(EDGE, [x, sill + 0.06, z + 0.06], [x, head - 0.06, z + 0.06]);
  }
  for (const [px, ph] of [[x0, sill], [x1, sill], [x0, head], [x1, head]] as const) space.line(GRAIN, [px, ph, z], [px + (px === x0 ? 0.06 : -0.06), ph + (ph === sill ? 0.06 : -0.06), z + 0.06]);
  box(space, x0 - 0.04, sill - 0.04, x1 + 0.04, sill, z - 0.05, z, EDGE);
}

function sideWindow(space: Space, x: number, sill: number, head: number, z0: number, z1: number, inward: number) {
  space.stroke(EDGE, sidePanel(x, sill, head, z0, z1), true);
  space.stroke(EDGE, sidePanel(x + inward * 0.06, sill + 0.06, head - 0.06, z0 + 0.06, z1 - 0.06), true);
  space.line(EDGE, [x + inward * 0.06, sill + 0.06, (z0 + z1) / 2], [x + inward * 0.06, head - 0.06, (z0 + z1) / 2]);
}

function backDoor(space: Space, x0: number, x1: number, floor: number, z: number, height = 2.1, handle: 1 | -1 = -1) {
  space.stroke(EDGE, [project([x0, floor, z]), project([x0, floor + height, z]), project([x1, floor + height, z]), project([x1, floor, z])]);
  space.stroke(EDGE, [project([x0 + 0.05, floor, z]), project([x0 + 0.05, floor + height - 0.05, z]), project([x1 - 0.05, floor + height - 0.05, z]), project([x1 - 0.05, floor, z])]);
  const hx = handle < 0 ? x1 - 0.14 : x0 + 0.14;
  space.line(EDGE, [hx, floor + 1.02, z], [hx - handle * 0.12, floor + 1.02, z]);
}

function picture(space: Space, x: number, h0: number, h1: number, z0: number, z1: number) {
  space.stroke(EDGE, sidePanel(x, h0, h1, z0, z1), true);
  space.stroke(GRAIN, sidePanel(x, h0 + 0.07, h1 - 0.07, z0 + 0.07, z1 - 0.07), true);
}

export function office(): Space {
  const [floor, ceiling, depth] = [FLOOR.eg, FLOOR.og1 - SLAB.total, DEPTH.building];
  const space = interior(roomOutline(X.fireInner, floor, X.stair0, ceiling), depth);
  boards(space, X.fireInner, X.stair0, floor, depth);
  backWindow(space, 0.95, 2.35, 0.6, 2.45, depth);
  backWindow(space, 2.95, 4.35, 0.6, 2.45, depth);
  bookshelf(space, 1.0, 4.0, floor, 0.85, depth - 0.34, 0.3);
  plant(space, 4.5, floor, 6.9, 1.3, 7);
  shelfAlongWall(space, floor);
  chair(space, 1.15, floor, 3.0, 1);
  chair(space, 4.4, floor, 3.0, -1);
  table(space, 1.45, 4.1, floor, 2.6, 3.9, 0.74);
  box(space, SCREEN.x0 + 0.27, floor + 0.74, SCREEN.x0 + 0.33, SCREEN.h0, 3.32, 3.38, EDGE);
  box(space, SCREEN.x0, SCREEN.h0, SCREEN.x1, SCREEN.h1, SCREEN.z, SCREEN.z + 0.03, EDGE);
  for (let row = 0; row < 4; row++) space.line(GRAIN, [SCREEN.x0 + 0.06, SCREEN.h1 - 0.09 - row * 0.07, SCREEN.z], [SCREEN.x1 - 0.06 - (row % 2) * 0.14, SCREEN.h1 - 0.09 - row * 0.07, SCREEN.z]);
  box(space, 2.95, floor + 0.74, 3.75, floor + 0.75, 2.85, 3.45, GRAIN);
  pendant(space, 2.78, ceiling, 3.25, 1.05);
  return space;
}

export const SHELF = { x0: X.fireInner, x1: X.fireInner + 0.36, height: 2.3, z0: 0.5, z1: 5.3 } as const;

export const SHELF_FACE: Point[] = sidePanel(SHELF.x1, FLOOR.eg, FLOOR.eg + SHELF.height, SHELF.z0, SHELF.z1);

function shelfAlongWall(space: Space, floor: number) {
  const { x0, x1, height, z0, z1 } = SHELF;
  const rows = 6;
  solid(space, roomOutline(x0, floor, x1, floor + height), z0, z1, EDGE);
  for (let row = 1; row < rows; row++) space.line(EDGE, [x1, floor + (row * height) / rows, z0], [x1, floor + (row * height) / rows, z1]);
  for (let row = 0; row < rows; row++) {
    const h0 = floor + (row * height) / rows + 0.02;
    let i = row * 11;
    for (let z = z0 + 0.05; z < z1 - 0.06; z += 0.055 + ((i * 7) % 4) * 0.012) {
      const tall = 0.24 + ((i * 13) % 5) * 0.015;
      if ((i * 31) % 9 !== 0) space.line(GRAIN, [x1, h0, z], [x1, h0 + tall, z]);
      i++;
    }
  }
}

export const SCREEN = { x0: 2.1, x1: 2.72, h0: 0.98, h1: 1.37, z: 3.3 } as const;
export const SCREEN_FACE: Point[] = panel(SCREEN.x0, SCREEN.h0, SCREEN.x1, SCREEN.h1, SCREEN.z);

export function lobby(): Space {
  const [floor, ceiling, depth] = [FLOOR.eg, FLOOR.og1 - SLAB.total, 4.6];
  const space = interior(roomOutline(X.lift1, floor, X.east0, ceiling), depth);
  for (let x = X.lift1 + 0.6; x < X.east0; x += 0.6) space.line(GRAIN, [x, floor, 0], [x, floor, depth]);
  for (let z = 0.6; z < depth; z += 0.6) space.line(GRAIN, [X.lift1, floor, z], [X.east0, floor, z]);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 3; row++) {
      const [x, h] = [13.3 + column * 0.42, 1.05 + row * 0.26];
      space.stroke(EDGE, panel(x, h, x + 0.38, h + 0.22, depth), true);
      space.line(GRAIN, [x + 0.06, h + 0.16, depth], [x + 0.2, h + 0.16, depth]);
    }
  }
  backDoor(space, 16.1, 17.4, floor, depth, 2.3);
  for (const x of [16.55, 16.95]) space.line(GRAIN, [x, floor + 0.1, depth], [x, floor + 2.2, depth]);
  table(space, 18.1, 19.7, floor, depth - 0.42, depth - 0.04, 0.45);
  return space;
}

export function storage(): Space {
  const [floor, ceiling, depth] = [FLOOR.kg, FLOOR.eg - SLAB.total, DEPTH.building];
  const space = interior(roomOutline(X.fireInner, floor, X.stair0, ceiling), depth);
  for (const z of [2.6, 5.2]) space.line(GRAIN, [X.fireInner, floor, z], [X.stair0, floor, z]);
  const z = 2.8;
  const top = floor + 2.2;
  for (const [x0, x1] of [[X.fireInner, 1.85], [1.85, 3.4], [3.4, X.stair0]] as const) {
    for (let x = x0 + 0.1; x < x1 - 0.04; x += 0.1) space.line(GRAIN, [x, floor + 0.1, z], [x, top - 0.08, z]);
    space.stroke(EDGE, panel(x0, floor, x1, top, z), true);
    space.stroke(EDGE, panel(x0 + 0.08, floor + 0.1, x1 - 0.08, top - 0.08, z), true);
  }
  box(space, 1.0, floor, 1.6, floor + 0.42, 1.4, 1.9, EDGE);
  box(space, 1.1, floor + 0.42, 1.5, floor + 0.7, 1.5, 1.85, EDGE);
  return space;
}

export function garage(): Space {
  const [floor, ceiling, depth] = [FLOOR.kg, FLOOR.eg - SLAB.total, DEPTH.building];
  const space = interior(roomOutline(X.lift1, floor, X.east0, ceiling), depth);
  for (const x of [13.3, 19.55]) space.line(GRAIN, [x, floor, 0.4], [x, floor, depth - 0.4]);
  space.stroke(EDGE, panel(14.2, floor, 18.6, floor + 2.1, depth), true);
  for (let h = floor + 0.52; h < floor + 2.1; h += 0.52) space.line(GRAIN, [14.2, h, depth], [18.6, h, depth]);
  box(space, 15.6, floor, 17.2, floor + 0.12, depth - 1.3, depth - 1.15, EDGE);
  car(space, 14.05, floor, 2.0);
  return space;
}

export function bedroom(floor: number): Space {
  const ceiling = floor + 3.06 - SLAB.total;
  const depth = 4.6;
  const space = interior(roomOutline(X.fireInner, floor, X.room1, ceiling), depth);
  boards(space, X.fireInner, X.room1, floor, depth);
  cupboard(space, X.fireInner, X.room1, floor, floor + 2.4, depth - 0.62, 0.62, 4);
  picture(space, X.fireInner, floor + 1.3, floor + 1.95, 1.45, 2.4);
  bed(space, X.fireInner, floor, 1.15);
  return space;
}

export function bath(floor: number): Space {
  const ceiling = floor + 3.06 - SLAB.total;
  const depth = 2.8;
  const space = interior(roomOutline(X.bath0, floor, X.stair0, ceiling), depth);
  tilesBack(space, X.bath0, X.stair0, floor + 0.56, floor + 2.1, depth);
  tilesSide(space, X.bath0, floor, floor + 2.1, 0, depth);
  space.line(EDGE, [X.bath0, floor + 2.1, 0], [X.bath0, floor + 2.1, depth], [X.stair0, floor + 2.1, depth]);
  solid(space, [[X.bath0, floor], [X.stair0, floor], [X.stair0, floor + 0.58], [X.bath0, floor + 0.58]], depth - 0.78, depth, EDGE);
  space.line(EDGE, [X.bath0 + 0.08, floor + 0.58, depth - 0.7], [X.stair0 - 0.08, floor + 0.58, depth - 0.7]);
  space.stroke(EDGE, sidePanel(X.bath0, floor + 1.15, floor + 1.95, 0.6, 1.1), true);
  box(space, X.bath0, floor + 0.8, X.bath0 + 0.46, floor + 0.9, 0.55, 1.15, EDGE);
  return space;
}

export function store(floor: number): Space {
  const ceiling = floor + 3.06 - SLAB.total;
  const depth = 2.0;
  const space = interior(roomOutline(X.lift1, floor, X.store1, ceiling), depth);
  for (const h of [0.45, 0.95, 1.45, 1.95]) box(space, X.lift1, floor + h - 0.03, X.store1, floor + h, depth - 0.42, depth, EDGE);
  box(space, 12.8, floor + 0.45, 13.2, floor + 0.75, depth - 0.38, depth - 0.06, EDGE);
  box(space, 13.25, floor + 0.95, 13.6, floor + 1.2, depth - 0.36, depth - 0.06, EDGE);
  return space;
}

export const FLAT_DOOR = { x0: 14.55, x1: 15.55, height: 2.1, z: 4.4 } as const;

export function hall(floor: number, ceiling = floor + 3.06 - SLAB.total, x0: number = X.hall0): Space {
  const { z } = FLAT_DOOR;
  const space = interior(roomOutline(x0, floor, X.hall1, ceiling), z);
  if (floor < 5) boards(space, x0, X.hall1, floor, z);
  backDoor(space, FLAT_DOOR.x0, FLAT_DOOR.x1, floor, z, FLAT_DOOR.height, 1);
  picture(space, X.hall1, floor + 1.2, floor + 1.9, 1.3, 2.5);
  return space;
}

export const KITCHEN_WINDOW = { x0: 17.7, x1: 19.3, sill: 1.05, head: 2.3 } as const;

export function living(floor: number, variant: 'sofa' | 'table'): Space {
  const ceiling = floor + 3.06 - SLAB.total;
  const depth = DEPTH.building;
  const space = interior(roomOutline(X.living0, floor, X.east0, ceiling), depth);
  boards(space, X.living0, X.east0, floor, depth);
  const { x0, x1, sill, head } = KITCHEN_WINDOW;
  backWindow(space, x0, x1, floor + sill, floor + head, depth);
  kitchen(space, X.living0, X.east0, floor, depth, { window: [x0, x1] });
  sideWindow(space, X.east0, floor + 0.9, floor + 2.3, 4.6, 6.1, -1);
  if (variant === 'sofa') {
    plant(space, 16.25, floor, 5.6, 1.5, 11);
    sofa(space, X.east0, floor, 1.7, 2.3, -1);
    table(space, 17.7, 18.7, floor, 2.2, 3.3, 0.42);
  } else {
    bookshelfSide(space, floor);
    chair(space, 16.4, floor, 3.9, 1);
    chair(space, 18.95, floor, 3.9, -1);
    table(space, 16.7, 18.7, floor, 3.6, 4.6);
    pendant(space, 17.7, ceiling, 4.1, 0.9);
  }
  return space;
}

function bookshelfSide(space: Space, floor: number) {
  const [x0, z0, z1, height] = [X.east0 - 0.34, 1.6, 3.4, 2.1];
  solid(space, roomOutline(x0, floor, X.east0, floor + height), z0, z1, EDGE);
  for (let row = 1; row < 5; row++) space.line(EDGE, [x0, floor + (row * height) / 5, z0], [x0, floor + (row * height) / 5, z1]);
  for (let row = 0; row < 5; row++) {
    let i = row * 5;
    for (let z = z0 + 0.06; z < z1 - 0.05; z += 0.06 + ((i * 7) % 3) * 0.015) {
      if ((i * 23) % 7 !== 0) space.line(GRAIN, [x0, floor + (row * height) / 5 + 0.02, z], [x0, floor + (row * height) / 5 + 0.24 + ((i * 11) % 4) * 0.02, z]);
      i++;
    }
  }
}

export function attic(): Space[] {
  const floor = FLOOR.dg;
  const west = interior([[X.fireInner, floor], [X.room1, floor], [X.room1, CEILING_DG], [CEILING_FROM, CEILING_DG], [X.fireInner, roofUnder(X.fireInner)]], 4.6);
  boards(west, X.fireInner, X.room1, floor, 4.6);
  const slope = (x: number, z: number): Vec => [x, roofUnder(x), z];
  west.stroke(EDGE, [slope(1.0, 1.5), slope(2.3, 1.5), slope(2.3, 2.6), slope(1.0, 2.6)].map((p) => project(p)), true);
  west.stroke(GRAIN, [slope(1.08, 1.58), slope(2.22, 1.58), slope(2.22, 2.52), slope(1.08, 2.52)].map((p) => project(p)), true);
  bed(west, X.fireInner, floor, 1.6, { length: 2.0, width: 1.4 });

  const small = interior(roomOutline(X.bath0, floor, X.stair0, CEILING_DG), 2.8);
  backDoor(small, 3.85, 4.75, floor, 2.8);

  const hallway = hall(floor, CEILING_DG, X.lift1 + 0.12);

  const eastOutline: Point[] = [[X.living0, floor], [X.east0, floor], [X.east0, roofUnder(X.east0)], [CEILING_TO, CEILING_DG], [X.living0, CEILING_DG]];
  const east = interior(eastOutline, DEPTH.building);
  boards(east, X.living0, X.east0, floor, DEPTH.building);
  backWindow(east, 17.1, 18.7, floor + 0.9, floor + 2.2, DEPTH.building);
  plant(east, 19.4, floor, 6.6, 1.1, 5);
  chair(east, 16.45, floor, 3.7, 1);
  chair(east, 18.6, floor, 3.7, -1);
  table(east, 16.75, 18.3, floor, 3.4, 4.4);
  pendant(east, 16.9, CEILING_DG, 3.9, 0.8);

  const top = CEILING_DG + 0.42;
  const loftFrom = X.fireInner + (top - EAVE_INNER) / ROOF.pitch;
  const loftTo = X.east0 - (top - EAVE_INNER) / ROOF.pitch;
  const loft = interior([[loftFrom, top], [loftTo, top], [MIDDLE, roofUnder(MIDDLE)]], DEPTH.building);
  for (const x of [6, 8.2, 12.3, 14.5]) loft.line(GRAIN, [x, roofUnder(x), 0], [x, roofUnder(x), DEPTH.building]);
  box(loft, X.lift0, top, X.lift1, FLOOR.dg + 3.62, 0, 2.0, EDGE);
  return [west, small, hallway, east, loft];
}

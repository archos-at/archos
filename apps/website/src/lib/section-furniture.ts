/** In metres at real size; each piece is drawn from the back to the front */

import type { Ink, Point } from './section-pen';
import { box, type Corner, project, solid, type Space, type Vec } from './section-space';

const FURNITURE: Ink = 'thin';
const DETAIL: Ink = 'faint';

function legs(space: Space, x0: number, x1: number, floor: number, top: number, z0: number, z1: number, size = 0.04) {
  for (const z of [z1 - size, z0]) for (const x of [x0, x1 - size]) box(space, x, floor, x + size, top, z, z + size, FURNITURE);
}

export function table(space: Space, x0: number, x1: number, floor: number, z0: number, z1: number, height = 0.75) {
  legs(space, x0 + 0.05, x1 - 0.05, floor, floor + height - 0.04, z0 + 0.05, z1 - 0.05);
  box(space, x0, floor + height - 0.04, x1, floor + height, z0, z1, FURNITURE);
}

export function chair(space: Space, x: number, floor: number, z0: number, facing: 1 | -1) {
  const side: Point[] = [[0, 0], [0.035, 0], [0.035, 0.42], [0.4, 0.42], [0.4, 0], [0.435, 0], [0.435, 0.46], [0.035, 0.46], [0.035, 0.84], [0, 0.84]];
  const profile = side.map(([dx, dh]): Point => [x + facing * (dx - 0.2175), floor + dh]);
  const back = facing > 0 ? x - 0.2175 : x + 0.2175 - 0.035;
  solid(space, profile, z0 + 0.41, z0 + 0.44, FURNITURE);
  box(space, back, floor + 0.56, back + 0.035, floor + 0.84, z0 + 0.03, z0 + 0.41, FURNITURE);
  box(space, x - 0.2, floor + 0.42, x + 0.2, floor + 0.46, z0 + 0.03, z0 + 0.41, FURNITURE);
  solid(space, profile, z0, z0 + 0.03, FURNITURE);
}

export function bed(space: Space, x0: number, floor: number, z0: number, { length = 2.05, width = 1.6 } = {}) {
  const x1 = x0 + length;
  box(space, x0 + 0.06, floor, x1, floor + 0.28, z0 + 0.05, z0 + width - 0.05, FURNITURE);
  box(space, x0 + 0.06, floor + 0.28, x1 - 0.02, floor + 0.5, z0 + 0.02, z0 + width - 0.02, FURNITURE);
  box(space, x0 + 0.12, floor + 0.5, x0 + 0.6, floor + 0.64, z0 + width / 2 + 0.04, z0 + width - 0.1, FURNITURE);
  box(space, x0 + 0.12, floor + 0.5, x0 + 0.6, floor + 0.64, z0 + 0.1, z0 + width / 2 - 0.04, FURNITURE);
  solid(space, [[x0 + 0.66, floor + 0.5], [x1 - 0.02, floor + 0.5], [x1 - 0.02, floor + 0.42], [x1 + 0.02, floor + 0.3], [x1 + 0.02, floor + 0.56, 'smooth'], [x1 - 0.1, floor + 0.6, 'smooth'], [x0 + 0.66, floor + 0.6]], z0 - 0.02, z0 + width + 0.02, FURNITURE);
  box(space, x0, floor, x0 + 0.06, floor + 1.05, z0, z0 + width, FURNITURE);
}

export function cupboard(space: Space, x0: number, x1: number, h0: number, h1: number, z: number, deep: number, doors: number) {
  box(space, x0, h0, x1, h1, z, z + deep, FURNITURE);
  for (let i = 1; i < doors; i++) {
    const x = x0 + ((x1 - x0) * i) / doors;
    space.line(DETAIL, [x, h0 + 0.02, z], [x, h1 - 0.02, z]);
  }
  for (let i = 0; i < doors; i++) {
    const x = x0 + ((x1 - x0) * (i + (i % 2 ? 0.12 : 0.88))) / doors;
    space.line(FURNITURE, [x, (h0 + h1) / 2 - 0.12, z], [x, (h0 + h1) / 2 + 0.12, z]);
  }
}

export function kitchen(space: Space, x0: number, x1: number, floor: number, wall: number, { window }: { window?: readonly [number, number] } = {}) {
  const front = wall - 0.62;
  const units = Math.max(2, Math.round((x1 - x0) / 0.6));
  box(space, x0, floor + 0.1, x1, floor + 0.86, front + 0.04, wall, FURNITURE);
  for (let i = 1; i < units; i++) {
    const x = x0 + ((x1 - x0) * i) / units;
    space.line(DETAIL, [x, floor + 0.12, front + 0.04], [x, floor + 0.84, front + 0.04]);
  }
  for (let i = 0; i < units; i++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / units;
    space.line(FURNITURE, [x - 0.12, floor + 0.78, front + 0.04], [x + 0.12, floor + 0.78, front + 0.04]);
  }
  box(space, x0, floor + 0.86, x1, floor + 0.9, front, wall, FURNITURE);
  const top = floor + 2.25;
  const spans = window ? [[x0, window[0] - 0.1], [window[1] + 0.1, x1]] : [[x0, x1]];
  for (const [a, b] of spans) {
    if (b - a < 0.5) continue;
    const doors = Math.max(1, Math.round((b - a) / 0.6));
    cupboard(space, a, b, floor + 1.45, top, wall - 0.35, 0.35, doors);
  }
}

export function sofa(space: Space, wall: number, floor: number, z0: number, length = 2.2, facing: 1 | -1 = 1) {
  const depth = 0.9;
  const arm = 0.18;
  const x = (dx: number): number => wall + facing * dx;
  const span = (a: number, b: number): [number, number] => [Math.min(x(a), x(b)), Math.max(x(a), x(b))];
  const ends = (z: number) => {
    const [x0, x1] = span(0, depth);
    box(space, x0, floor + 0.08, x1, floor + 0.62, z, z + arm, FURNITURE);
  };
  ends(z0 + length - arm);
  const body: Corner[] = [[x(0), floor + 0.08], [x(depth), floor + 0.08], [x(depth), floor + 0.44], [x(0.24), floor + 0.44], [x(0.2), floor + 0.84, 'smooth'], [x(0.04), floor + 0.86, 'smooth'], [x(0), floor + 0.8]];
  solid(space, body, z0 + arm, z0 + length - arm, FURNITURE);
  space.line(DETAIL, [x(0.26), floor + 0.44, z0 + length / 2], [x(depth - 0.02), floor + 0.44, z0 + length / 2]);
  for (const z of [z0 + 0.4, z0 + length - 0.4]) {
    const [x0, x1] = span(0.02, 0.1);
    box(space, x0, floor, x1, floor + 0.08, z, z + 0.05, FURNITURE);
  }
  ends(z0);
}

export function bookshelf(space: Space, x0: number, x1: number, floor: number, height: number, z: number, deep = 0.32) {
  box(space, x0, floor, x0 + 0.025, floor + height, z, z + deep, FURNITURE);
  box(space, x1 - 0.025, floor, x1, floor + height, z, z + deep, FURNITURE);
  const rows = Math.round(height / 0.38);
  for (let row = 0; row < rows; row++) {
    const h = floor + 0.06 + (row * (height - 0.06)) / rows;
    let x = x0 + 0.05;
    let i = row * 7;
    while (x < x1 - 0.12) {
      const width = 0.025 + ((i * 37) % 5) * 0.008;
      const tall = 0.22 + ((i * 53) % 7) * 0.012;
      if ((i * 29) % 11 !== 0) space.loop(DETAIL, [x, h, z + 0.04], [x + width, h, z + 0.04], [x + width, h + tall, z + 0.04], [x, h + tall, z + 0.04]);
      x += width + 0.004 + ((i * 17) % 13 === 0 ? 0.12 : 0);
      i++;
    }
    box(space, x0 + 0.025, h - 0.025, x1 - 0.025, h, z, z + deep, FURNITURE);
  }
  box(space, x0, floor + height - 0.025, x1, floor + height, z, z + deep, FURNITURE);
}

export function pendant(space: Space, x: number, ceiling: number, z: number, drop = 0.9) {
  space.line(DETAIL, [x, ceiling, z], [x, ceiling - drop, z]);
  solid(space, [[x - 0.2, ceiling - drop - 0.22], [x + 0.2, ceiling - drop - 0.22], [x + 0.07, ceiling - drop], [x - 0.07, ceiling - drop]], z - 0.2, z + 0.2, FURNITURE);
}

export function plant(space: Space, x: number, floor: number, z: number, height = 1.4, seed = 3) {
  const middle = z + 0.18;
  const random = seeded(seed);
  for (let i = 0; i < 9; i++) {
    const lean = (i - 4) * 0.11 + (random() - 0.5) * 0.08;
    const top: Vec = [x + lean * height * 0.6, floor + 0.38 + height * (0.55 + random() * 0.45), middle];
    space.line(DETAIL, [x, floor + 0.38, middle], top);
    const [tx, th] = [top[0], top[1]];
    const size = 0.12 + random() * 0.08;
    const tilt = Math.atan2(th - floor - 0.38, tx - x);
    const leaf: Vec[] = Array.from({ length: 9 }, (_, k) => {
      const t = (k / 8) * Math.PI * 2;
      const [u, v] = [Math.cos(t) * size, Math.sin(t) * size * 0.42];
      return [tx + u * Math.cos(tilt) - v * Math.sin(tilt) + Math.cos(tilt) * size, th + u * Math.sin(tilt) + v * Math.cos(tilt) + Math.sin(tilt) * size, middle];
    });
    space.hide(leaf.map((p) => project(p)));
    space.loop(FURNITURE, ...leaf);
  }
  solid(space, [[x - 0.15, floor], [x + 0.15, floor], [x + 0.19, floor + 0.38], [x - 0.19, floor + 0.38]], z, z + 0.36, FURNITURE);
}

export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tree(space: Space, x: number, ground: number, z: number, height: number, seed: number, ink: Ink = 'thin') {
  const random = seeded(seed);
  const trunk = height * 0.32;
  const crown = { x, h: ground + trunk + (height - trunk) * 0.5, rx: height * 0.36, rh: (height - trunk) * 0.56 };
  const inCrown = ([px, ph]: Point): boolean => ((px - crown.x) / crown.rx) ** 2 + ((ph - crown.h) / crown.rh) ** 2 < 1;
  const strokes: [Point, Point, number][] = [];
  const grow = (from: Point, angle: number, length: number, level: number) => {
    const bend = (random() - 0.5) * 0.25;
    const middle: Point = [from[0] + Math.cos(angle + bend) * length * 0.5, from[1] + Math.sin(angle + bend) * length * 0.5];
    const to: Point = [middle[0] + Math.cos(angle - bend) * length * 0.5, middle[1] + Math.sin(angle - bend) * length * 0.5];
    if (level < 5 && !inCrown(to)) return;
    strokes.push([from, middle, level], [middle, to, level]);
    if (level <= 0) return;
    const upright = (Math.PI / 2 - angle) * 0.25;
    grow(to, angle + upright + (random() - 0.5) * 0.3, length * (0.74 + random() * 0.12), level - 1);
    const sides = random() < 0.4 ? [random() < 0.5 ? -1 : 1] : [-1, 1];
    for (const side of sides) grow(to, angle + side * (0.5 + random() * 0.45), length * (0.5 + random() * 0.22), level - 1 - (random() < 0.3 ? 1 : 0));
  };
  const lean = (random() - 0.5) * 0.06;
  const fork: Point = [x + lean * trunk, ground + trunk];
  grow(fork, Math.PI / 2 + lean, height * 0.15, 8);
  const width = height * 0.016;
  space.line(ink, [x - width, ground, z], [fork[0] - width * 0.6, fork[1], z]);
  space.line(ink, [x + width, ground, z], [fork[0] + width * 0.6, fork[1], z]);
  for (const [a, b, level] of strokes) space.line(level > 3 ? ink : 'faint', [a[0], a[1], z], [b[0], b[1], z]);
}

export function car(space: Space, x: number, floor: number, z0: number, width = 1.8) {
  const at = (dx: number, dh: number): Point => [x + dx, floor + dh];
  const smooth = (dx: number, dh: number): Corner => [x + dx, floor + dh, 'smooth'];
  const rear = 0.86;
  const front = 3.5;
  const arch = (axle: number): Corner[] =>
    Array.from({ length: 9 }, (_, i) => {
      const t = Math.PI - (i / 8) * Math.PI;
      return smooth(axle + Math.cos(t) * 0.4, 0.31 + Math.sin(t) * 0.4);
    });
  const inset = 0.14;
  solid(space, [at(0.32, 0.98), at(3.06, 0.98), smooth(2.42, 1.4), smooth(2.12, 1.47), smooth(1.4, 1.5), smooth(0.66, 1.46), at(0.34, 1.34), at(0.2, 1.0)], z0 + inset, z0 + width - inset, { face: FURNITURE, depth: FURNITURE });
  const body: Corner[] = [
    at(0.1, 0.3),
    at(rear - 0.42, 0.3),
    ...arch(rear),
    at(front - 0.42, 0.3),
    ...arch(front),
    at(4.2, 0.3),
    at(4.3, 0.5),
    smooth(4.28, 0.7),
    smooth(4.12, 0.83),
    smooth(3.65, 0.93),
    at(3.1, 1.0),
    at(0.3, 1.02),
    smooth(0.08, 0.96),
    smooth(0.03, 0.84),
    at(0.02, 0.58),
  ];
  solid(space, body, z0, z0 + width, { face: 'line', depth: FURNITURE });
  const glass = (z: number): Point[] => [at(0.42, 1.0), at(2.92, 1.0), at(2.34, 1.37), at(2.08, 1.42), at(0.7, 1.41), at(0.44, 1.28)].map(([px, ph]) => project([px, ph, z]));
  space.stroke(FURNITURE, glass(z0 + inset), true);
  for (const [dx, h0, h1] of [[1.7, 1.0, 1.42], [1.78, 1.0, 1.42]] as const) space.line(FURNITURE, [x + dx, floor + h0, z0 + inset], [x + dx, floor + h1, z0 + inset]);
  for (const [dx, h0, h1] of [[1.74, 0.36, 1.0], [2.98, 0.42, 1.0], [0.52, 0.66, 1.02]] as const) space.line(FURNITURE, [x + dx, floor + h0, z0], [x + dx, floor + h1, z0]);
  space.line(DETAIL, [x + 0.1, floor + 0.8, z0], [x + 4.18, floor + 0.8, z0]);
  for (const dx of [1.36, 2.6]) space.line(FURNITURE, [x + dx, floor + 0.9, z0], [x + dx + 0.16, floor + 0.9, z0]);
  for (const axle of [rear, front]) {
    const ring = (r: number): Point[] => Array.from({ length: 28 }, (_, i) => project([x + axle + Math.cos((i / 28) * Math.PI * 2) * r, floor + 0.31 + Math.sin((i / 28) * Math.PI * 2) * r, z0 + 0.02]));
    space.hide(ring(0.31));
    space.stroke('line', ring(0.31), true);
    space.stroke(FURNITURE, ring(0.2), true);
    space.stroke(DETAIL, ring(0.06), true);
  }
}

import { at, circle, dashed, dimensionAcross, dimensionUp, hatch, insulation, line, Pen, poly, rect, shape, type Ink, type Layer, type Point } from './section-pen';
import { pathOf, Space } from './section-space';

export interface Bounds {
  x0: number;
  h0: number;
  x1: number;
  h1: number;
}

export interface Sheet {
  bounds: Bounds;
  layers: () => Layer[];
}

export const WINDOW = { raw: [1.36, 1.46], plaster: 0.015, gap: 0.02, frame: 0.07, sash: 0.06, sill: 0.9 } as const;

export function opening(inset: number): { x0: number; h0: number; x1: number; h1: number; width: number; height: number } {
  const [w, h] = WINDOW.raw;
  return { x0: inset, h0: WINDOW.sill + inset, x1: w - inset, h1: WINDOW.sill + h - inset, width: w - 2 * inset, height: h - 2 * inset };
}

export const CLEAR = WINDOW.gap + WINDOW.frame;

function windowSheet(): Layer[] {
  const pen = new Pen();
  const raw = opening(0);
  const finished = opening(WINDOW.plaster);
  const frame = opening(WINDOW.gap);
  const clear = opening(CLEAR);
  const glass = opening(CLEAR + WINDOW.sash);
  pen.draw('cut', line(-0.75, 0, 2.05, 0));
  pen.draw('thin', hatch(-0.75, -0.08, 2.05, 0, 0.1), line(-0.75, 0.08, 2.05, 0.08), line(-0.75, 2.66, 2.05, 2.66));
  pen.draw('line', rect(finished.x0, finished.h0, finished.x1, finished.h1));
  pen.draw('line', rect(frame.x0, frame.h0, frame.x1, frame.h1), rect(clear.x0, clear.h0, clear.x1, clear.h1));
  pen.draw('thin', rect(glass.x0, glass.h0, glass.x1, glass.h1));
  for (const [a, b] of [[[frame.x0, frame.h0], [clear.x0, clear.h0]], [[frame.x1, frame.h0], [clear.x1, clear.h0]], [[frame.x0, frame.h1], [clear.x0, clear.h1]], [[frame.x1, frame.h1], [clear.x1, clear.h1]]] as [Point, Point][]) {
    pen.draw('thin', poly([a, b]));
  }
  pen.draw('thin', line(glass.x0 + 0.1, glass.h1 - 0.35, glass.x0 + 0.35, glass.h1 - 0.1), line(glass.x0 + 0.1, glass.h1 - 0.5, glass.x0 + 0.5, glass.h1 - 0.1));
  pen.draw('line', line(glass.x1 - 0.02, 1.62, glass.x1 + 0.05, 1.62), line(glass.x1 + 0.05, 1.62, glass.x1 + 0.05, 1.5));
  pen.draw('line', rect(-0.07, 0.87, raw.x1 + 0.07, 0.91));
  pen.draw('thin', dimensionAcross(0.62, clear.x0, clear.x1, 0.09), dimensionUp(1.6, clear.h0, clear.h1, 0.09));

  const masonry: [number, number] = [2.55, 2.8];
  const skin = 2.98;
  for (const [h0, h1] of [[0.1, WINDOW.sill], [WINDOW.sill + WINDOW.raw[1], 2.66]] as const) {
    pen.draw('line', rect(masonry[0], h0, masonry[1], h1));
    pen.draw('thin', hatch(masonry[0], h0, masonry[1], h1, 0.07), insulation(masonry[1], h0, skin, h1, 0.07));
    pen.draw('line', line(masonry[0] - 0.015, h0, masonry[0] - 0.015, h1), line(skin, h0, skin, h1));
  }
  pen.draw('poche', rect(masonry[0], 2.36, masonry[1], 2.66), rect(2.3, 2.66, 3.0, 2.86), rect(2.3, -0.12, 3.0, 0));
  pen.draw('paper', rect(2.72, frame.h0, 2.81, frame.h1));
  pen.draw('line', rect(2.72, frame.h0, 2.81, frame.h0 + 0.07), rect(2.72, frame.h1 - 0.07, 2.81, frame.h1), line(2.75, frame.h0 + 0.07, 2.75, frame.h1 - 0.07), line(2.78, frame.h0 + 0.07, 2.78, frame.h1 - 0.07));
  pen.draw('line', rect(2.5, 0.87, 2.72, 0.91), poly([[2.81, 0.92], [3.04, 0.88], [3.04, 0.85]]));

  const top = -0.3;
  const face = -0.55;
  const back = -0.73;
  pen.draw('line', rect(-0.75, face, 0, top));
  pen.draw('thin', hatch(-0.75, face, 0, top, 0.07), insulation(-0.75, back, 0, face, 0.07));
  pen.draw('line', line(-0.75, top + 0.015, 0, top + 0.015), line(0, top + 0.015, 0.015, top + 0.015), line(0.015, top + 0.015, 0.015, -0.46), line(-0.75, back, 0.05, back), line(0.05, back, 0.05, -0.55));
  pen.draw('paper', rect(WINDOW.gap, -0.55, CLEAR, -0.46));
  pen.draw('line', rect(WINDOW.gap, -0.55, CLEAR, -0.46), line(CLEAR, -0.52, 0.55, -0.52), line(CLEAR, -0.49, 0.55, -0.49));
  pen.draw('thin', dashed([0, top + 0.1], [0, WINDOW.sill - 0.1], 0.08, 0.06));
  return pen.done();
}

export const STACKS = ['bund', 'wien', 'noe', 'ooe', 'stmk', 'ktn', 'sbg', 'tirol', 'vbg', 'bgld'] as const;

export const stackAt = (i: number): Point => [(i % 5) * 2.9, i < 5 ? 4.3 : 0];

export const SHEET_OF_LAW = { width: 2.0, height: 2.7, pulled: 1 } as const;

function registrySheet(): Layer[] {
  const pen = new Pen();
  const { width: w, height: h } = SHEET_OF_LAW;
  STACKS.forEach((_, i) => {
    const [x, y] = stackAt(i);
    pen.draw('paper', rect(x, y, x + w, y + h));
    pen.draw('line', rect(x, y, x + w, y + h));
    const sheets = 3 + ((i * 3) % 4);
    for (let k = 1; k <= sheets; k++) {
      const o = k * 0.09;
      const p = o - 0.09;
      pen.draw('line', poly([[x + p, y + h + p], [x + o, y + h + o], [x + w + o, y + h + o], [x + w + o, y + o], [x + w + p, y + p]]));
    }
    pen.draw('line', line(x + 0.25, y + h - 0.4, x + 1.25, y + h - 0.4));
    for (let row = 0; row < 7; row++) pen.draw('thin', line(x + 0.25, y + h - 0.8 - row * 0.24, x + w - 0.25 - ((row * 5 + i) % 4) * 0.18, y + h - 0.8 - row * 0.24));
    pen.draw('thin', line(x - 0.2, y - 0.02, x + w + 0.6, y - 0.02));
  });
  return pen.done();
}

export const EXISTING: [number, number, number, number][] = [
  [0, -3.5, 20.65, -3.16],
  [0, -3.16, 0.3, 9.12],
  [20.2, -0.4, 20.65, 0],
  [20.2, 2.4, 20.65, 3.4],
  [20.2, 5.7, 20.65, 6.46],
  [20.2, 8.76, 20.65, 9.12],
  [0.3, -0.4, 5, 0],
  [0.3, 3.0, 5, 3.4],
  [0.3, 6.06, 5, 6.46],
  [8.77, -0.4, 20.2, 0],
  [8.77, 3.0, 20.2, 3.4],
  [8.77, 6.06, 20.2, 6.46],
  [0.3, 9.12, 5, 9.52],
  [8.77, 9.12, 20.2, 9.52],
  [5, -3.16, 5.25, 9.12],
  [12.45, -3.16, 12.65, 9.12],
  [20.2, -3.16, 20.65, -0.4],
];

export const NEW_WALLS: [number, number, number, number][] = [
  [0, 9.12, 0.3, 11.6],
  [5, 9.52, 5.25, 12.18],
  [12.45, 9.52, 12.65, 12.18],
  [3.4, 9.52, 3.52, 11.9],
  [15.65, 9.52, 15.77, 12.18],
  [20.2, 9.52, 20.65, 10.9],
  [3.09, 12.18, 17.41, 12.4],
];

export const NEW_ROOF: Point[] = [[0.3, 10.82], [10.25, 15.68], [20.2, 10.82], [21.15, 10.36], [21.15, 10.81], [10.25, 16.13], [0.3, 11.27]];

function submissionSheet(): Layer[] {
  const pen = new Pen();
  pen.draw('line', rect(-5.6, -7.2, 40.8, 19.2));
  pen.draw('cut', rect(-5, -6.6, 40.2, 18.6));
  for (const [x0, h0, x1, h1] of EXISTING) {
    pen.draw('line', rect(x0, h0, x1, h1));
    pen.draw('thin', hatch(x0, h0, x1, h1, 0.2));
  }
  pen.draw('line', line(-2, 0, 0, 0), line(20.65, 0, 23, 0));
  for (const floor of [3.4, 6.46, 9.52]) pen.draw('thin', line(0.3, floor, 20.2, floor));
  for (let i = 0; i < 3; i++) {
    const [floor, height] = [[0, 3.4], [3.4, 3.06], [6.46, 3.06]][i];
    const n = i === 0 ? 10 : 9;
    const riser = height / (2 * n);
    const steps: Point[] = [[6.45 + (n - 1) * 0.29, floor]];
    for (let k = 0; k < n; k++) steps.push([6.45 + (n - 1 - k) * 0.29, floor + (k + 1) * riser], [6.45 + Math.max(0, n - 2 - k) * 0.29, floor + (k + 1) * riser]);
    pen.draw('thin', poly(steps), line(5.25, floor + n * riser, 6.45, floor + n * riser), line(6.45, floor + n * riser, 6.45 + (n - 1) * 0.29, floor + height));
  }
  pen.draw('thin', dimensionUp(-2.6, -3.16, 0, 0.3), dimensionUp(-2.6, 0, 3.4, 0.3), dimensionUp(-2.6, 3.4, 6.46, 0.3), dimensionUp(-2.6, 6.46, 9.52, 0.3), dimensionUp(-2.6, 9.52, 12.18, 0.3), dimensionAcross(-4.6, 0, 20.65, 0.3));

  const lx = 27;
  pen.draw('line', rect(lx, 6, lx + 9.4, 16.4));
  pen.draw('thin', line(lx + 9.4, 5, lx + 9.4, 17.4), line(lx + 11.4, 5, lx + 11.4, 17.4), line(lx - 1, 6, lx - 1, 17.4));
  pen.draw('line', rect(lx + 1.2, 8, lx + 6.2, 16.4));
  pen.draw('thin', hatch(lx + 1.2, 8, lx + 6.2, 16.4, 0.5));
  pen.draw('line', circle(lx + 1.3, 3.8, 0.8), shape([[lx + 1.3, 4.6], [lx + 1.65, 3.3], [lx + 1.3, 3.6], [lx + 0.95, 3.3]]));

  pen.draw('line', rect(26, -6.6, 40.2, -0.4));
  pen.draw('thin', line(26, -2.3, 40.2, -2.3), line(26, -4, 40.2, -4), line(26, -5.3, 40.2, -5.3), line(33.6, -6.6, 33.6, -4));
  return pen.done();
}

export const iso = (x: number, y: number, z: number): Point => [(x - y) * 0.866, z - (x + y) * 0.5];

const isoLine = (a: [number, number, number], b: [number, number, number]) => poly([iso(...a), iso(...b)]);

export function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
  return {
    top: shape([iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)]),
    front: shape([iso(x1, y0, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x1, y0, z1)]),
    side: shape([iso(x0, y1, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x0, y1, z1)]),
  };
}

export const oblique = (x: number, y: number, z: number): Point => [x + y * 0.41, z + y * 0.287];

export const PLOT = { depth: 34.6, width: 18, building: 20.65, street: 40, permitted: 12, roof: 7.5 } as const;

export const ENVELOPE_PROFILE: Point[] = [
  [0, 0],
  [0, PLOT.permitted],
  [PLOT.roof, PLOT.permitted + PLOT.roof],
  [PLOT.building - PLOT.roof, PLOT.permitted + PLOT.roof],
  [PLOT.building, PLOT.permitted],
  [PLOT.building, 0],
];

export const ZONED_HOUSE = { eave: 11.05, ridge: 16.1 } as const;

type Spot3 = readonly [x: number, y: number, z: number];

function face(space: Space, ink: Ink, corners: readonly Spot3[]) {
  const outline = corners.map(([x, y, z]) => oblique(x, y, z));
  space.hide(outline);
  space.stroke(ink, outline, true);
}

const strokes = (space: Space, ink: Ink, ...corners: Spot3[]) => space.stroke(ink, corners.map(([x, y, z]) => oblique(x, y, z)));

function dashes(space: Space, ink: Ink, a: Spot3, b: Spot3, on: number, off: number) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  for (let s = 0; s < length; s += on + off) {
    const [t0, t1] = [s / length, Math.min(s + on, length) / length];
    const at = (t: number): Spot3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    strokes(space, ink, at(t0), at(t1));
  }
}

function zoningSheet(): Layer[] {
  const space = new Space();
  const { depth, width, building, street } = PLOT;
  const { eave, ridge } = ZONED_HOUSE;
  const middle = building / 2;
  const [near, far] = [-2, width + 9];

  strokes(space, 'line', [0, 0, 0], [depth, 0, 0], [depth, width, 0], [0, width, 0], [0, 0, 0]);
  strokes(space, 'thin', [0, width, 0], [0, far, 0]);
  strokes(space, 'line', [depth, near, 0], [depth, far, 0]);
  strokes(space, 'thin', [depth + 1.8, near, 0], [depth + 1.8, far, 0]);
  strokes(space, 'line', [street + 2.6, near, 0], [street + 2.6, far, 0]);
  dashes(space, 'thin', [depth + 6.2, near, 0], [depth + 6.2, far, 0], 1.4, 1.1);
  for (const y of [7.6, 9.6]) strokes(space, 'thin', [building, y, 0], [depth, y, 0]);

  const [y0, y1, top] = [width, far, 14.2];
  face(space, 'faint', [[0, y0, top], [building, y0, top], [building, y1, top], [0, y1, top]]);
  face(space, 'faint', [[building, y0, 0], [building, y1, 0], [building, y1, top], [building, y0, top]]);
  for (const z of [1.2, 4.6, 7.8, 11]) {
    for (let y = y0 + 1; y < y1 - 1; y += 2.6) face(space, 'faint', [[building, y, z], [building, y + 1.2, z], [building, y + 1.2, z + 1.6], [building, y, z + 1.6]]);
  }
  face(space, 'faint', [[0, y0, 0], [building, y0, 0], [building, y0, top], [0, y0, top]]);

  face(space, 'line', [[0, 0, eave], [middle, 0, ridge], [middle, width, ridge], [0, width, eave]]);
  face(space, 'line', [[middle, 0, ridge], [building, 0, eave], [building, width, eave], [middle, width, ridge]]);
  for (const y of [3.2, 12.4]) {
    const slope = (t: number): Spot3 => [building - t, y, eave + ((ridge - eave) * t) / middle];
    const [a, b] = [slope(2.2), slope(3.6)];
    face(space, 'thin', [a, [a[0], a[1] + 1.1, a[2]], [b[0], b[1] + 1.1, b[2]], b]);
  }
  face(space, 'line', [[building, 0, 0], [building, width, 0], [building, width, eave], [building, 0, eave]]);
  for (const [z, height] of [[4.3, 1.6], [7.4, 1.6]] as const) {
    for (let y = 1.4; y < width - 1; y += 2.9) face(space, 'thin', [[building, y, z], [building, y + 1.4, z], [building, y + 1.4, z + height], [building, y, z + height]]);
  }
  for (const [ya, yb] of [[1.2, 7.2], [10.8, 16.8]] as const) face(space, 'thin', [[building, ya, 0.5], [building, yb, 0.5], [building, yb, 2.7], [building, ya, 2.7]]);
  face(space, 'line', [[building, 7.9, 0], [building, 9.3, 0], [building, 9.3, 2.5], [building, 7.9, 2.5]]);
  strokes(space, 'thin', [building, 0, 3.3], [building, width, 3.3]);
  face(space, 'line', [[0, 0, 0], [building, 0, 0], [building, 0, eave], [middle, 0, ridge], [0, 0, eave]]);

  const pen = new Pen();
  for (const ink of ['faint', 'thin', 'line'] as const) pen.draw(ink, pathOf(space.lines().filter((segment) => segment.ink === ink)));
  return pen.done();
}

export const BAUKLASSEN = [
  { key: 'I', min: 2.5, max: 9 },
  { key: 'II', min: 2.5, max: 12 },
  { key: 'III', min: 9, max: 16 },
  { key: 'IV', min: 12, max: 21 },
  { key: 'V', min: 16, max: 26 },
] as const;

export const FRONT = { from: 10, to: 28, eave: 11.05, ridge: 16.1 } as const;

function streetSheet(): Layer[] {
  const pen = new Pen();
  pen.draw('cut', line(-4, 0, 44, 0));
  pen.draw('thin', hatch(-4, -0.6, 44, 0, 0.7));
  for (const { max } of BAUKLASSEN) pen.draw('thin', dashed([-4, max], [40.6, max], 0.5, 0.35));

  pen.draw('line', poly([[0, 0], [0, 6.6], [FRONT.from, 6.6]]), poly([[-0.3, 6.6], [1.2, 8.8], [8.8, 8.8], [FRONT.from, 6.6]]));
  for (const x of [1.2, 4.4, 7.6]) for (const h of [1, 4]) pen.draw('line', rect(x, h, x + 1.3, h + 1.7)), pen.draw('thin', line(x + 0.65, h, x + 0.65, h + 1.7));
  pen.draw('line', poly([[FRONT.to, 0], [FRONT.to, 15], [39, 15], [39, 0]]), line(FRONT.to, 15.4, 39, 15.4), line(FRONT.to, 15, FRONT.to, 15.4), line(39, 15, 39, 15.4));
  for (let x = 29.2; x < 37; x += 2.5) for (const h of [1, 4.2, 7.4, 10.6]) pen.draw('thin', rect(x, h, x + 1.3, h + 2));

  const { from, to, eave, ridge } = FRONT;
  pen.draw('paper', rect(from, 0, to, ridge));
  pen.draw('line', rect(from, 0, to, eave), poly([[from, eave], [from, ridge], [to, ridge], [to, eave]]), line(from - 0.15, eave + 0.18, to + 0.15, eave + 0.18), line(from, 3.4, to, 3.4));
  for (let x = from + 1; x < to - 2; x += 3.4) {
    for (const h of [4.3, 7.4]) pen.draw('line', rect(x, h, x + 1.5, h + 1.6)), pen.draw('thin', line(x + 0.75, h, x + 0.75, h + 1.6), line(x - 0.1, h, x + 1.6, h));
    pen.draw('line', rect(x + 0.2, 12.4, x + 1.3, 13.5));
  }
  pen.draw('line', rect(from + 0.8, 0.4, from + 7, 2.8), rect(from + 8.4, 0, from + 10, 2.6), line(from + 8.1, 2.9, from + 10.3, 2.9), rect(from + 11.6, 0.9, from + 17.2, 2.8));
  for (let x = from + 2.35; x < from + 7; x += 1.55) pen.draw('thin', line(x, 0.4, x, 2.8));
  pen.draw('thin', line(from + 9.2, 0, from + 9.2, 2.6), line(from + 13.5, 0.9, from + 13.5, 2.8), line(from + 15.3, 0.9, from + 15.3, 2.8));
  for (let h = 11.7; h < ridge; h += 0.55) pen.draw('thin', line(from, h, to, h));
  return pen.done();
}

export const SLABS = { depth: 20.65, width: 14, storeys: 4, plotDepth: 34.6, plotWidth: 18, shift: [24.5, -17] as const, gap: 4.2 } as const;

export const SLAB_AREAS = { floors: SLABS.storeys * Math.round(SLABS.depth * SLABS.width), plot: Math.round(SLABS.plotDepth * SLABS.plotWidth) } as const;

export function slab(i: number) {
  const [dx, dy] = SLABS.shift;
  return box(dx, dx + SLABS.depth, dy, dy + SLABS.width, i * SLABS.gap, i * SLABS.gap + 0.6);
}

function slabsSheet(): Layer[] {
  const pen = new Pen();
  const { plotDepth, plotWidth, depth, width } = SLABS;
  const [y0, y1] = [(plotWidth - width) / 2, (plotWidth + width) / 2];
  pen.draw('line', shape([iso(0, 0, 0), iso(plotDepth, 0, 0), iso(plotDepth, plotWidth, 0), iso(0, plotWidth, 0)]));
  pen.draw('thin', shape([iso(0, y0, 0), iso(depth, y0, 0), iso(depth, y1, 0), iso(0, y1, 0)]));
  pen.draw('faint', isoLine([plotDepth + 1.8, -3, 0], [plotDepth + 1.8, plotWidth + 3, 0]), isoLine([plotDepth, -3, 0], [plotDepth, 0, 0]), isoLine([plotDepth, plotWidth, 0], [plotDepth, plotWidth + 3, 0]));
  return pen.done();
}

export const PLAN = { width: 20.65, depth: 14, cut: 5.6 } as const;

function door(pen: Pen, x: number, y: number, size: number, turn: 'ne' | 'nw' | 'se' | 'sw') {
  const dx = turn.endsWith('e') ? 1 : -1;
  const dy = turn.startsWith('n') ? 1 : -1;
  pen.draw('line', line(x, y, x, y + dy * size));
  pen.draw('thin', `M${at([x, y + dy * size])}A${size} ${size} 0 0 ${dx * dy > 0 ? 1 : 0} ${at([x + dx * size, y])}`);
}

function planSheet(): Layer[] {
  const pen = new Pen();
  const { width, depth, cut } = PLAN;
  pen.draw('poche', rect(0, 0, 0.3, depth));
  const windows = { south: [[1.1, 2.5], [6.6, 8], [16.4, 19]], north: [[0.9, 2.4], [3.7, 4.6], [6.3, 9.3], [13, 14.4], [16.6, 19.4]] } as const;
  const wall = (y0: number, y1: number, openings: readonly (readonly [number, number])[]) => {
    let from = 0.3;
    for (const [a, b] of openings) {
      pen.draw('poche', rect(from, y0, a, y1));
      pen.draw('thin', line(a, y0, b, y0), line(a, y1, b, y1), line(a, y0 + 0.2, b, y0 + 0.2), line(a, y0 + 0.26, b, y0 + 0.26));
      from = b;
    }
    pen.draw('poche', rect(from, y0, 20.65, y1));
  };
  wall(0, 0.45, windows.south);
  wall(depth - 0.45, depth, windows.north);
  pen.draw('poche', rect(20.2, 0.45, width, 4), rect(20.2, 6.4, width, depth - 0.45));
  pen.draw('thin', line(20.2, 4, 20.2, 6.4), line(width, 4, width, 6.4), line(20.4, 4, 20.4, 6.4));
  for (const x of [5, 12.45]) {
    const w = x === 5 ? 0.25 : 0.2;
    pen.draw('poche', rect(x, 0.45, x + w, 8.2), rect(x, 9.2, x + w, depth - 0.45));
  }
  pen.draw('poche', rect(3.4, 0.45, 3.52, 5.6), rect(3.4, 6.5, 3.52, 9), rect(0.3, 9, 3.6, 9.12), rect(4.5, 9, 5, 9.12));
  pen.draw('poche', rect(13.75, 3, 13.87, 9), rect(15.65, 0.45, 15.77, 7.2), rect(15.65, 8.2, 15.77, depth - 0.45), rect(12.65, 3, 13.87, 3.12), rect(12.65, 9, 14.4, 9.12), rect(15.4, 9, 15.65, 9.12));
  door(pen, 3.52, 5.6, 0.9, 'ne');
  door(pen, 3.6, 9, 0.9, 'ne');
  door(pen, 5.25, 8.2, 1, 'ne');
  door(pen, 12.45, 8.2, 1, 'nw');
  door(pen, 15.65, 7.2, 1, 'nw');
  door(pen, 14.4, 9, 1, 'se');
  door(pen, 13.75, 7.6, 0.8, 'sw');

  for (const [y0, y1] of [[4.3, 5.8], [6, 7.5]] as const) {
    pen.draw('line', rect(6.45, y0, 8.77, y1));
    for (let x = 6.74; x < 8.7; x += 0.29) pen.draw('thin', line(x, y0, x, y1));
  }
  pen.draw('thin', line(6.45, 5.05, 9.6, 5.05), poly([[9.3, 5.25], [9.6, 5.05], [9.3, 4.85]]), line(6.2, 6.75, 8.77, 6.75));
  pen.draw('line', line(5.25, 4.3, 6.45, 4.3), line(5.25, 7.5, 6.45, 7.5));
  pen.draw('poche', rect(10.55, 3.6, 12.45, 3.8), rect(10.55, 6, 12.45, 6.2), rect(10.55, 3.8, 10.75, 4.2), rect(10.55, 5.4, 10.75, 6));
  pen.draw('line', rect(10.9, 4, 12.3, 5.8), line(10.9, 4, 12.3, 5.8), line(10.9, 5.8, 12.3, 4));

  pen.draw('thin', rect(0.45, 1, 1.9, 3), rect(0.55, 2.55, 1.8, 2.9), rect(3.65, 0.6, 4.85, 1.35), circle(4.25, 2.4, 0.3), rect(4.4, 3.4, 4.9, 4.2));
  pen.draw('thin', rect(0.45, 12.2, 2.9, 13.35), circle(1.1, 12.8, 0.2), circle(2.2, 12.8, 0.2), rect(1.2, 10, 2.6, 11.2));
  pen.draw('thin', rect(17.2, 1.2, 19.8, 2.2), rect(17.6, 2.7, 19.2, 3.5), rect(16.6, 10, 18.6, 11), circle(17.1, 9.6, 0.25), circle(18.1, 9.6, 0.25), circle(17.1, 11.4, 0.25), circle(18.1, 11.4, 0.25));
  pen.draw('thin', rect(12.75, 3.3, 13.2, 8.8), line(12.75, 12.6, 15.5, 12.6), circle(13.4, 13.1, 0.2), circle(14.6, 13.1, 0.2));

  pen.draw('line', dashed([-1.6, cut], [-0.4, cut], 0.5, 0.14), dashed([width + 0.4, cut], [width + 1.6, cut], 0.5, 0.14));
  pen.draw('line', poly([[-1.6, cut], [-1.6, cut + 0.9]]), shape([[-1.78, cut + 0.6], [-1.6, cut + 0.95], [-1.42, cut + 0.6]]));
  pen.draw('line', poly([[width + 1.6, cut], [width + 1.6, cut + 0.9]]), shape([[width + 1.42, cut + 0.6], [width + 1.6, cut + 0.95], [width + 1.78, cut + 0.6]]));
  pen.draw('thin', dimensionAcross(-1.3, 0, width, 0.3), dimensionUp(-2.8, 0, depth, 0.3));
  return pen.done();
}

export const SHEETS = {
  window: { bounds: { x0: -1.5, h0: -1.25, x1: 4.3, h1: 3.2 }, layers: windowSheet },
  registry: { bounds: { x0: -1, h0: -1.6, x1: 15, h1: 8.2 }, layers: registrySheet },
  submission: { bounds: { x0: -6, h0: -7.5, x1: 41.2, h1: 19.5 }, layers: submissionSheet },
  zoning: { bounds: { x0: -17, h0: -5, x1: 52, h1: 27 }, layers: zoningSheet },
  street: { bounds: { x0: -6, h0: -3, x1: 52, h1: 32 }, layers: streetSheet },
  slabs: { bounds: { x0: -18, h0: -30, x1: 58, h1: 14 }, layers: slabsSheet },
  plan: { bounds: { x0: -4.5, h0: -3, x1: 24.5, h1: 16.5 }, layers: planSheet },
} satisfies Record<string, Sheet>;

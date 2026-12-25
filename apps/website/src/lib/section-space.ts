import type { Ink, Point } from './section-pen';

export type Vec = readonly [x: number, h: number, z: number];

export interface Camera {
  x: number;
  h: number;
  distance: number;
}

export const CAMERA: Camera = { x: 10.25, h: 5.2, distance: 30 };

export const shrink = (z: number, camera: Camera = CAMERA): number => camera.distance / (camera.distance + z);

export function project([x, h, z]: Vec, camera: Camera = CAMERA): Point {
  const k = shrink(z, camera);
  return [camera.x + (x - camera.x) * k, camera.h + (h - camera.h) * k];
}

/** Twice the signed area, positive when the outline runs anticlockwise */
const signedArea = (polygon: readonly Point[]): number =>
  polygon.reduce((sum, [x0, h0], i) => {
    const [x1, h1] = polygon[(i + 1) % polygon.length];
    return sum + x0 * h1 - x1 * h0;
  }, 0);

export const anticlockwise = (polygon: readonly Point[]): Point[] => (signedArea(polygon) < 0 ? [...polygon].reverse() : [...polygon]);

export function within(a: Point, b: Point, polygon: readonly Point[], margin = 0): [number, number] | null {
  let [from, to] = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const [px, ph] = polygon[i];
    const [qx, qh] = polygon[(i + 1) % polygon.length];
    const [nx, nh] = [qh - ph, px - qx];
    const length = Math.hypot(nx, nh);
    if (length < 1e-12) continue;
    const reach = -margin * length - (nx * (a[0] - px) + nh * (a[1] - ph));
    const pace = nx * (b[0] - a[0]) + nh * (b[1] - a[1]);
    if (Math.abs(pace) < 1e-12) {
      if (reach <= 0) return null;
    } else if (pace > 0) to = Math.min(to, reach / pace);
    else from = Math.max(from, reach / pace);
    if (from >= to) return null;
  }
  return [from, to];
}

interface Segment {
  ink: Ink;
  a: Point;
  b: Point;
}

const boxOf = (points: readonly Point[]): [number, number, number, number] => [
  Math.min(...points.map(([x]) => x)),
  Math.min(...points.map(([, h]) => h)),
  Math.max(...points.map(([x]) => x)),
  Math.max(...points.map(([, h]) => h)),
];

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

const MARGIN = 1.5e-3;

function distance([px, ph]: Point, [ax, ah]: Point, [bx, bh]: Point): number {
  const [dx, dh] = [bx - ax, bh - ah];
  const length = dx * dx + dh * dh;
  const t = length < 1e-18 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (ph - ah) * dh) / length));
  return Math.hypot(px - ax - t * dx, ph - ah - t * dh);
}

function winds([px, ph]: Point, polygon: readonly Point[]): boolean {
  let winding = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ah] = polygon[i];
    const [bx, bh] = polygon[(i + 1) % polygon.length];
    const side = (bx - ax) * (ph - ah) - (px - ax) * (bh - ah);
    if (ah <= ph && bh > ph && side > 0) winding++;
    else if (ah > ph && bh <= ph && side < 0) winding--;
  }
  return winding !== 0;
}

export function outside(a: Point, b: Point, polygon: readonly Point[]): [number, number][] {
  const cuts = [0, 1];
  const [dx, dh] = [b[0] - a[0], b[1] - a[1]];
  for (let i = 0; i < polygon.length; i++) {
    const [p, q] = [polygon[i], polygon[(i + 1) % polygon.length]];
    const [ex, eh] = [q[0] - p[0], q[1] - p[1]];
    const denominator = dx * eh - dh * ex;
    if (Math.abs(denominator) < 1e-14) continue;
    const t = ((p[0] - a[0]) * eh - (p[1] - a[1]) * ex) / denominator;
    const u = ((p[0] - a[0]) * dh - (p[1] - a[1]) * dx) / denominator;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) cuts.push(t);
  }
  cuts.sort((m, n) => m - n);
  const kept: [number, number][] = [];
  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1], cuts[i]];
    if (to - from < 1e-9) continue;
    const middle = lerp(a, b, (from + to) / 2);
    const hidden = winds(middle, polygon) && polygon.every((p, k) => distance(middle, p, polygon[(k + 1) % polygon.length]) > MARGIN);
    if (hidden) continue;
    const last = kept[kept.length - 1];
    if (last && Math.abs(last[1] - from) < 1e-9) last[1] = to;
    else kept.push([from, to]);
  }
  return kept;
}

/** Lines are kept until something nearer is laid over them: draw from the back to the front */
export class Space {
  private segments: Segment[] = [];
  private readonly region: Point[] | null;

  constructor(region?: readonly Point[]) {
    this.region = region ? anticlockwise(region) : null;
  }

  stroke(ink: Ink, points: readonly Point[], closed = false): this {
    const ends = closed ? [...points, points[0]] : points;
    for (let i = 1; i < ends.length; i++) {
      const [a, b] = [ends[i - 1], ends[i]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      if (!this.region) {
        this.segments.push({ ink, a, b });
        continue;
      }
      const kept = within(a, b, this.region, -1e-6);
      if (kept) this.segments.push({ ink, a: lerp(a, b, kept[0]), b: lerp(a, b, kept[1]) });
    }
    return this;
  }

  line(ink: Ink, ...points: Vec[]): this {
    return this.stroke(ink, points.map((p) => project(p)));
  }

  loop(ink: Ink, ...points: Vec[]): this {
    return this.stroke(ink, points.map((p) => project(p)), true);
  }

  hide(polygon: readonly Point[]): this {
    if (polygon.length < 3 || Math.abs(signedArea(polygon)) < 1e-9) return this;
    const [x0, h0, x1, h1] = boxOf(polygon);
    const kept: Segment[] = [];
    for (const segment of this.segments) {
      const { a, b } = segment;
      if (Math.max(a[0], b[0]) <= x0 || Math.min(a[0], b[0]) >= x1 || Math.max(a[1], b[1]) <= h0 || Math.min(a[1], b[1]) >= h1) {
        kept.push(segment);
        continue;
      }
      for (const [from, to] of outside(a, b, polygon)) kept.push({ ...segment, a: lerp(a, b, from), b: lerp(a, b, to) });
    }
    this.segments = kept;
    return this;
  }

  hide3(...points: Vec[]): this {
    return this.hide(points.map((p) => project(p)));
  }

  take(other: Space): this {
    for (const { ink, a, b } of other.segments) this.stroke(ink, [a, b]);
    return this;
  }

  lines(): readonly Segment[] {
    return this.segments;
  }
}

export type Corner = Point | readonly [x: number, h: number, smooth: 'smooth'];

const pointOf = (corner: Corner): Point => [corner[0], corner[1]];
const isSmooth = (corner: Corner): boolean => corner.length === 3;

export interface SolidInk {
  face: Ink;
  depth?: Ink;
}

export function solid(space: Space, profile: readonly Corner[], z0: number, z1: number, ink: Ink | SolidInk, camera: Camera = CAMERA): Point[] {
  const { face, depth = face } = typeof ink === 'string' ? { face: ink } : ink;
  const flipped = signedArea(profile.map(pointOf)) < 0;
  const corners = flipped ? [...profile].reverse() : [...profile];
  const points = corners.map(pointOf);
  const near = points.map(([x, h]) => project([x, h, z0], camera));
  const far = points.map(([x, h]) => project([x, h, z1], camera));
  const n = points.length;
  const seen = points.map(([px, ph], i) => {
    const [qx, qh] = points[(i + 1) % n];
    return (qh - ph) * (camera.x - px) + (px - qx) * (camera.h - ph) > 1e-9;
  });
  const order = points
    .map((_, i) => i)
    .filter((i) => seen[i])
    .sort((i, j) => {
      const mid = (k: number): number => {
        const [a, b] = [near[k], near[(k + 1) % n]];
        return Math.hypot((a[0] + b[0]) / 2 - camera.x, (a[1] + b[1]) / 2 - camera.h);
      };
      return mid(j) - mid(i);
    });
  for (const i of order) {
    const j = (i + 1) % n;
    space.hide([near[i], near[j], far[j], far[i]]);
    space.stroke(depth, [far[i], far[j]]);
    for (const k of [i, j]) {
      const crease = seen[k] && seen[(k + n - 1) % n];
      if (!crease || !isSmooth(corners[k])) space.stroke(depth, [near[k], far[k]]);
    }
  }
  space.hide(near);
  space.stroke(face, near, true);
  return near;
}

export const box = (space: Space, x0: number, h0: number, x1: number, h1: number, z0: number, z1: number, ink: Ink | SolidInk): Point[] =>
  solid(space, [[x0, h0], [x1, h0], [x1, h1], [x0, h1]], z0, z1, ink);

export const panel = (x0: number, h0: number, x1: number, h1: number, z: number): Point[] =>
  ([[x0, h0, z], [x1, h0, z], [x1, h1, z], [x0, h1, z]] as const).map((p) => project(p));

export const sidePanel = (x: number, h0: number, h1: number, z0: number, z1: number): Point[] =>
  ([[x, h0, z0], [x, h0, z1], [x, h1, z1], [x, h1, z0]] as const).map((p) => project(p));

const round = (value: number, digits: number): string => {
  const text = (Math.round(value * 10 ** digits) / 10 ** digits).toFixed(digits).replace(/\.?0+$/, '');
  return (text === '-0' ? '0' : text).replace(/^(-?)0\./, '$1.');
};

export function pathOf(segments: readonly { a: Point; b: Point }[], digits = 2): string {
  const scale = 10 ** digits;
  const key = ([x, h]: Point): string => `${Math.round(x * scale)},${Math.round(h * scale)}`;
  const seen = new Set<string>();
  let d = '';
  let at: Point | null = null;
  let lastCommand = '';
  let lastNumber = '';
  const emit = (command: 'M' | 'l', values: number[]) => {
    if (command !== lastCommand || command === 'M') {
      d += command;
      lastNumber = '';
    }
    for (const value of values) {
      const number = round(value, digits);
      const joined = lastNumber === '' || number.startsWith('-') || (number.startsWith('.') && lastNumber.includes('.'));
      d += (joined ? '' : ' ') + number;
      lastNumber = number;
    }
    lastCommand = command;
  };
  for (const { a, b } of segments) {
    const [ka, kb] = [key(a), key(b)];
    if (ka === kb || seen.has(`${ka} ${kb}`) || seen.has(`${kb} ${ka}`)) continue;
    seen.add(`${ka} ${kb}`);
    const [ax, ay] = [Math.round(a[0] * scale) / scale, -Math.round(a[1] * scale) / scale];
    const [bx, by] = [Math.round(b[0] * scale) / scale, -Math.round(b[1] * scale) / scale];
    if (!at || key(at) !== ka) emit('M', [ax, ay]);
    emit('l', [bx - ax, by - ay]);
    at = b;
  }
  return d;
}

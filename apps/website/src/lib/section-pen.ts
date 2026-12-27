export type Point = readonly [x: number, height: number];

export type Ink = 'paper' | 'poche' | 'cut' | 'line' | 'thin' | 'faint' | 'existing' | 'new';

export interface Layer {
  ink: Ink;
  d: string;
}

export const num = (value: number): string => String(Math.round(value * 1000) / 1000);

export const at = ([x, h]: Point): string => `${num(x)} ${num(-h)}`;

export const poly = (points: readonly Point[]): string => `M${points.map(at).join('L')}`;

export const shape = (points: readonly Point[]): string => `${poly(points)}Z`;

export const line = (x0: number, h0: number, x1: number, h1: number): string => poly([[x0, h0], [x1, h1]]);

export const rect = (x0: number, h0: number, x1: number, h1: number): string => shape([[x0, h0], [x1, h0], [x1, h1], [x0, h1]]);

export function circle(x: number, h: number, r: number): string {
  return `M${at([x - r, h])}a${num(r)} ${num(r)} 0 1 0 ${num(2 * r)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-2 * r)} 0Z`;
}

export function dashed([x0, h0]: Point, [x1, h1]: Point, on = 0.22, off = 0.16): string {
  const length = Math.hypot(x1 - x0, h1 - h0);
  const point = (t: number): Point => [x0 + ((x1 - x0) * t) / length, h0 + ((h1 - h0) * t) / length];
  let d = '';
  for (let t = 0; t < length; t += on + off) d += poly([point(t), point(Math.min(t + on, length))]);
  return d;
}

export const dashedPath = (points: readonly Point[], on?: number, off?: number): string =>
  points.slice(1).map((to, i) => dashed(points[i], to, on, off)).join('');

/** Insulation as architects draw it: a zigzag across the layer, along the longer side */
export function insulation(x0: number, h0: number, x1: number, h1: number, pitch = 0.18): string {
  const flat = x1 - x0 >= h1 - h0;
  const length = flat ? x1 - x0 : h1 - h0;
  const steps = Math.max(2, Math.round(length / pitch));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (length * i) / steps;
    const side = i % 2;
    points.push(flat ? [x0 + t, side ? h1 : h0] : [side ? x1 : x0, h0 + t]);
  }
  return poly(points);
}

/** Parallel strokes at 45° inside a box, for earth, existing walls and marked floors */
export function hatch(x0: number, h0: number, x1: number, h1: number, pitch: number): string {
  let d = '';
  for (let c = h0 - x1 + pitch; c < h1 - x0; c += pitch) {
    const from = Math.max(x0, h0 - c);
    const to = Math.min(x1, h1 - c);
    if (to > from) d += line(from, from + c, to, to + c);
  }
  return d;
}

/** The architect's short oblique tick at an end of a dimension */
export const tick = (x: number, h: number, size = 0.18): string => line(x - size / 2, h - size / 2, x + size / 2, h + size / 2);

export function dimensionUp(x: number, h0: number, h1: number, size?: number): string {
  return line(x, h0 - 0.2, x, h1 + 0.2) + tick(x, h0, size) + tick(x, h1, size) + line(x - 0.2, h0, x + 0.2, h0) + line(x - 0.2, h1, x + 0.2, h1);
}

export function dimensionAcross(h: number, x0: number, x1: number, size?: number): string {
  return line(x0 - 0.2, h, x1 + 0.2, h) + tick(x0, h, size) + tick(x1, h, size) + line(x0, h - 0.2, x0, h + 0.2) + line(x1, h - 0.2, x1, h + 0.2);
}

export class Pen {
  private readonly layers = new Map<Ink, string>();

  draw(ink: Ink, ...paths: string[]): this {
    this.layers.set(ink, (this.layers.get(ink) ?? '') + paths.join(''));
    return this;
  }

  done(): Layer[] {
    const order: Ink[] = ['faint', 'existing', 'paper', 'thin', 'line', 'new', 'poche', 'cut'];
    return order.flatMap((ink) => (this.layers.has(ink) ? [{ ink, d: this.layers.get(ink)! }] : []));
  }
}

type Point = readonly [number, number];

// Unit: a wall’s short arm, 128 on the sheet.
const UNIT = 128;
const CENTRE: Point = [720, 344];
const ACROSS = Math.sqrt(3) / 2;
const HEIGHT = 1.25;
const GAP = 0.3;
export const PLOT = '280 60 960 670';
export const ALONE = '464 106 512 476';
const SUN: Point = [1.55, 0.3];
const ALONG: Point = [ACROSS, -0.5];
const DOWN: Point = [ACROSS, 0.5];

const cornerX = ACROSS / 4;
const cornerY = HEIGHT + (GAP * HEIGHT + 0.75) / 2;
const FRONT: Point[] = [[cornerX - ACROSS, cornerY - 0.5], [cornerX, cornerY], [cornerX + 2 * ACROSS, cornerY - 1]];
const BACK: Point[] = FRONT.map(([x, y]) => [-x, -y + HEIGHT]);

const move = ([x, y]: Point, [dx, dy]: Point, by = 1): Point => [x + dx * by, y + dy * by];
const at = ([x, y]: Point): Point => [CENTRE[0] + x * UNIT, CENTRE[1] + y * UNIT];
const write = (point: Point) => at(point).map((n) => n.toFixed(1)).join(' ');
const area = (points: Point[]) => `M${points.map(write).join('L')}Z`;
const line = (a: Point, b: Point) => `M${write(a)}L${write(b)}`;

/** Both walls, raised to `share` of their height; at 1 they are the symbol. */
export const wallsAt = (share: number) =>
  [BACK, FRONT].map((foot) => area([...foot, ...foot.map((p) => move(p, [0, -HEIGHT * share])).reverse()])).join('');

export const wallAboutCentre = (side: 'back' | 'front') => {
  const foot = side === 'back' ? BACK : FRONT;
  const points = [...foot, ...foot.map((p) => move(p, [0, -HEIGHT])).reverse()];
  return `M${points.map(([x, y]) => `${(x * UNIT).toFixed(1)} ${(y * UNIT).toFixed(1)}`).join('L')}Z`;
};

/** What the walls shade on the ground at that height. */
export const shadeAt = (share: number) =>
  [BACK, FRONT]
    .flatMap((foot) => [[foot[0], foot[1]], [foot[2], foot[1]]])
    .map(([a, b]) => area([a, b, move(b, SUN, share), move(a, SUN, share)]))
    .join('');

export const footprint = [BACK, FRONT].map((foot) => `M${foot.map(write).join('L')}`).join('');

export const hatching = Array.from({ length: 76 }, (_, i) => move([0, 0], [0.5, ACROSS], (i - 25) * 0.08))
  .map((middle) => line(move(middle, ALONG, -4), move(middle, ALONG, 5)))
  .join('');

export const axes = [
  { name: 'A', from: move(FRONT[1], ALONG, -1.75), to: move(FRONT[1], ALONG, 4.1) },
  { name: 'B', from: move(BACK[1], ALONG, -3.4), to: move(BACK[1], ALONG, 3.0) },
  { name: '1', from: move(BACK[1], DOWN, -1.9), to: move(BACK[1], DOWN, 4.2) },
  { name: '2', from: move(FRONT[1], DOWN, -3.4), to: move(FRONT[1], DOWN, 1.8) },
].map(({ name, from, to }) => ({ name, path: line(from, to), head: at(from) }));

const measured = [FRONT[1], FRONT[2]].map((p) => move(p, DOWN, 0.55));
export const dimension = [
  line(measured[0], measured[1]),
  ...measured.map((p) => line(move(p, DOWN, -0.42), move(p, DOWN, 0.12))),
  ...measured.map((p) => line(move(p, [-0.05, -0.09]), move(p, [0.05, 0.09]))),
].join('');

export const people = ([[-2.05, 1.18, 1], [-1.7, 1.36, -1], [3.0, 0.6, -1]] as const).map(([x, y, facing]) => ({
  place: at([x, y]),
  facing,
  shade: line([x, y], move([x, y], SUN, 0.22)),
}));

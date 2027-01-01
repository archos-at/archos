import { expect, test } from 'bun:test';
import { BRAND_MARK } from './brand-mark';
import { wallAboutCentre, wallsAt } from './raised-symbol';

const pointsOf = (path: string) => [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
const edgesOf = (path: string) => {
  const points = pointsOf(path);
  const lengths = points.map(([x, y], i) => Math.hypot(x - points[(i + 1) % points.length][0], y - points[(i + 1) % points.length][1]));
  const longest = Math.max(...lengths);
  return lengths.map((length) => length / longest).sort();
};

test('a raised wall has the proportions of the brand symbol’s wall', () => {
  const [drawn] = BRAND_MARK.path.split('Z');
  const brand = edgesOf(drawn);
  for (const side of ['back', 'front'] as const) edgesOf(wallAboutCentre(side)).forEach((edge, i) => expect(edge).toBeCloseTo(brand[i], 2));
});

test('before they rise the walls have no height', () => {
  const [back] = wallsAt(0).split('Z');
  const points = pointsOf(back);
  expect(points.slice(0, 3)).toEqual(points.slice(3).reverse());
});

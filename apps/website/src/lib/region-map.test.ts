import { describe, expect, test } from 'bun:test';
import { STATE_SLUGS, type StateSlug } from '../i18n/knowledge-paths';
import { MAP_CARD_CSS, MAP_FRAME, OUTLINE_SIZE, borderPathData, hatchPattern, labelOf, mapCard, outlinePathData, ringsOf, statePathData, type Point } from './region-map';
import { editionsIn, PARTS } from './guideline-editions';
import { withTokens } from './token-values';

const key = ([x, y]: Point) => `${x},${y}`;
const edges = (ring: Point[]) => ring.slice(1).map((point, i) => [ring[i], point] as const);
const undirected = (a: Point, b: Point) => [key(a), key(b)].sort().join(' ');
const area = (ring: Point[]) => edges(ring).reduce((sum, [[x1, y1], [x2, y2]]) => sum + (x1 * y2 - x2 * y1) / 2, 0);
const stateArea = (slug: StateSlug) => {
  const [outer, ...rest] = ringsOf(slug).map((ring) => Math.abs(area(ring)));
  const hole = slug === 'niederoesterreich' ? -1 : 1;
  return rest.reduce((sum, size) => sum + hole * size, outer);
};
const inside = ([x, y]: Point, rings: Point[][]) =>
  rings.flatMap(edges).reduce((odd, [[x1, y1], [x2, y2]]) => ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd), false);

const users = new Map<string, number>();
for (const slug of STATE_SLUGS)
  for (const [a, b] of ringsOf(slug).flatMap(edges)) users.set(undirected(a, b), (users.get(undirected(a, b)) ?? 0) + 1);
const unshared = [...users].filter(([, count]) => count === 1).map(([edge]) => edge.split(' '));

describe('the outlines of the states', () => {
  test('are closed rings inside the sheet, one set for each of the nine states', () => {
    expect(STATE_SLUGS.length).toBe(9);
    for (const slug of STATE_SLUGS) {
      const rings = ringsOf(slug);
      expect(rings.length).toBeGreaterThan(0);
      for (const ring of rings) {
        expect(key(ring[0])).toBe(key(ring[ring.length - 1]));
        expect(new Set(ring.map(key)).size).toBeGreaterThan(3);
        for (const [x, y] of ring) {
          expect(x >= 0 && x <= OUTLINE_SIZE.width && y >= 0 && y <= OUTLINE_SIZE.height).toBe(true);
        }
      }
    }
  });

  test('leave no gap and no overlap between neighbours', () => {
    expect(Math.max(...users.values())).toBe(2);
    const degree = new Map<string, number>();
    for (const edge of unshared) for (const end of edge) degree.set(end, (degree.get(end) ?? 0) + 1);
    expect(new Set(degree.values())).toEqual(new Set([2]));
    const neighbours = new Map<string, string[]>();
    for (const [a, b] of unshared) {
      neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
      neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
    }
    const seen = new Set<string>();
    const queue = [unshared[0][0]];
    while (queue.length) {
      const point = queue.pop()!;
      if (seen.has(point)) continue;
      seen.add(point);
      queue.push(...neighbours.get(point)!);
    }
    expect(seen.size).toBe(neighbours.size);
  });

  test('keep the states at their size and place', () => {
    const bySize = [...STATE_SLUGS].sort((a, b) => stateArea(b) - stateArea(a));
    expect(bySize.slice(0, 3)).toEqual(['niederoesterreich', 'steiermark', 'tirol']);
    expect(bySize.at(-1)).toBe('wien');
    const east = (slug: StateSlug) => Math.max(...ringsOf(slug).flat().map(([x]) => x));
    const byEast = [...STATE_SLUGS].sort((a, b) => east(a) - east(b));
    expect(byEast[0]).toBe('vorarlberg');
    expect(byEast.at(-1)).toBe('burgenland');
  });

  test('leave the hole out of the edge of the state around the capital, and no other ring', () => {
    for (const slug of STATE_SLUGS) {
      const rings = outlinePathData(slug).split('Z').filter(Boolean).length;
      expect(rings).toBe(ringsOf(slug).length - (slug === 'niederoesterreich' ? 1 : 0));
    }
  });

  test('are drawn as path data, each border once', () => {
    for (const slug of STATE_SLUGS) expect(statePathData(slug)).toMatch(/^M[\d. ML]+Z(M[\d. ML]+Z)*$/);
    expect(borderPathData('national').length).toBeGreaterThan(borderPathData('state').length / 2);
  });
});

describe('the names on the map', () => {
  test('point at their own state', () => {
    for (const slug of STATE_SLUGS) expect(inside(labelOf(slug).anchor, ringsOf(slug))).toBe(true);
  });

  test('stand apart enough to be tapped on a phone', () => {
    const perPixel = MAP_FRAME.width / 358;
    for (const a of STATE_SLUGS)
      for (const b of STATE_SLUGS) {
        if (a === b) continue;
        const [[x1, y1], [x2, y2]] = [labelOf(a).at, labelOf(b).at];
        expect(Math.hypot(x1 - x2, y1 - y2) / perPixel).toBeGreaterThanOrEqual(44);
      }
    for (const slug of STATE_SLUGS) {
      const [x] = labelOf(slug).at;
      expect((x - MAP_FRAME.x) / perPixel - 22).toBeGreaterThanOrEqual(0);
      expect((x - MAP_FRAME.x) / perPixel + 22).toBeLessThanOrEqual(358);
    }
  });
});

describe('the hatching', () => {
  test('has a pattern for every edition in force, all of them different', () => {
    const editions = [...new Set(PARTS.flatMap(editionsIn))];
    const patterns = editions.map((edition) => hatchPattern('h', edition));
    expect(new Set(patterns).size).toBe(editions.length);
    expect(() => hatchPattern('h', 1999)).toThrow();
  });
});

describe('the share card', () => {
  const declared = new Set([...MAP_CARD_CSS.matchAll(/\.([\w-]+)/g)].map(([, name]) => name).filter((name) => /^map-/.test(name)));

  test.each([undefined, ...STATE_SLUGS])('%s uses only declared classes and fits the space under the headline', (slug) => {
    const card = mapCard(slug);
    expect(card).not.toContain('<svg');
    for (const [, names] of card.matchAll(/class="([^"]+)"/g))
      for (const name of names.split(' ')) expect(declared.has(name)).toBe(true);
    const points = [...card.matchAll(/<path class="map-(?:state|border|nation|marked)"[^>]*? d="([^"]+)"/g)]
      .flatMap(([, d]) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]));
    expect(points.length).toBeGreaterThan(100);
    for (const [x, y] of points) expect(x >= 0 && x <= 1200 && y >= 230 && y <= 630).toBe(true);
    expect(card).toContain('class="map-marked"');
  });

  test('reads only tokens the website has', () => {
    expect(() => withTokens(MAP_CARD_CSS)).not.toThrow();
  });
});

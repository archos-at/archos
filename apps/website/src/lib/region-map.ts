import outlines from '../data/state-outlines.json';
import { STATE_SLUGS, type StateSlug } from '../i18n/knowledge-paths';
import { guidelinesOf, latestChange } from './guideline-editions';

export type Point = readonly [number, number];
type Placement = (point: Point) => Point;

export const OUTLINE_SIZE = { width: outlines.width, height: outlines.height };

export const MAP_FRAME = { x: -12, y: -12, width: 2290, height: outlines.height + 24 };

const ARCS: readonly (readonly Point[])[] = outlines.arcs.map((flat) =>
  Array.from({ length: flat.length / 2 }, (_, i): Point => [flat[2 * i], flat[2 * i + 1]]));

const arc = (ref: number): readonly Point[] => (ref >= 0 ? ARCS[ref] : [...ARCS[-1 - ref]].reverse());

/** Closed rings, the first point repeated at the end */
export function ringsOf(slug: StateSlug): Point[][] {
  return outlines.states[slug].rings.map((refs) => refs.flatMap((ref, i) => arc(ref).slice(i === 0 ? 0 : 1)));
}

const asIs: Placement = (point) => point;

const trace = (points: readonly Point[], place: Placement): string =>
  points.map((point, i) => `${i === 0 ? 'M' : 'L'}${place(point).join(' ')}`).join('');

export const statePathData = (slug: StateSlug, place: Placement = asIs): string =>
  ringsOf(slug).map((ring) => `${trace(ring.slice(0, -1), place)}Z`).join('');

const sharedArcs = new Map<number, number>();
for (const slug of STATE_SLUGS)
  for (const ref of outlines.states[slug].rings.flat()) {
    const index = ref >= 0 ? ref : -1 - ref;
    sharedArcs.set(index, (sharedArcs.get(index) ?? 0) + 1);
  }

const turn = (ring: Point[]): number =>
  Math.sign(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0));

export function outlinePathData(slug: StateSlug, place: Placement = asIs): string {
  const rings = ringsOf(slug);
  return rings.filter((ring) => turn(ring) === turn(rings[0])).map((ring) => `${trace(ring.slice(0, -1), place)}Z`).join('');
}

export function borderPathData(kind: 'national' | 'state', place: Placement = asIs): string {
  const users = kind === 'national' ? 1 : 2;
  return ARCS.filter((_, index) => sharedArcs.get(index) === users).map((points) => trace(points, place)).join('');
}

const CALLOUTS: Partial<Record<StateSlug, { at: Point; ringedOnCard: boolean }>> = {
  wien: { at: [2135, 150], ringedOnCard: true },
  burgenland: { at: [2135, 560], ringedOnCard: true },
  vorarlberg: { at: [140, 340], ringedOnCard: false },
};

export function labelOf(slug: StateSlug): { at: Point; anchor: Point; callout: boolean } {
  const [x, y] = outlines.states[slug].anchor;
  const anchor: Point = [x, y];
  return { at: CALLOUTS[slug]?.at ?? anchor, anchor, callout: slug in CALLOUTS };
}

/** Density and direction tell the editions apart: the newer the edition, the denser the sheet */
const HATCHING: Record<number, { spacing: number; kind: 'dots' | 'lines' | 'cross'; angle: number }> = {
  2015: { spacing: 28, kind: 'dots', angle: 0 },
  2019: { spacing: 30, kind: 'lines', angle: -45 },
  2023: { spacing: 15, kind: 'lines', angle: 45 },
  2025: { spacing: 18, kind: 'cross', angle: 45 },
};

export function hatchPattern(id: string, edition: number, scale = 1, classes = { line: 'map-hatch', dot: 'map-dot' }): string {
  const hatch = HATCHING[edition];
  if (!hatch) throw new Error(`the map has no hatching for edition ${edition}`);
  const { kind } = hatch;
  const size = Math.round(hatch.spacing * scale * 100) / 100;
  const mark = kind === 'dots'
    ? `<circle class="${classes.dot}" cx="${size / 2}" cy="${size / 2}" r="${Math.round(2.6 * scale * 100) / 100}"/>`
    : `<path class="${classes.line}" d="M${size / 2} 0V${size}${kind === 'cross' ? `M0 ${size / 2}H${size}` : ''}"/>`;
  const turn = hatch.angle ? ` patternTransform="rotate(${hatch.angle})"` : '';
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}"${turn}>${mark}</pattern>`;
}

export const MAP_CARD_CSS = [
  '.map-state { fill: none; stroke: none; }',
  '.map-border { fill: none; stroke: var(--line-strong); stroke-width: 1.2; }',
  '.map-nation { fill: none; stroke: var(--ink); stroke-width: 2.6; stroke-linejoin: round; }',
  '.map-hatch { fill: none; stroke: var(--line-strong); stroke-width: 0.9; }',
  '.map-hatch-marked { fill: none; stroke: var(--markup); stroke-width: 1.2; }',
  '.map-dot { fill: var(--line-strong); }',
  '.map-dot-marked { fill: var(--markup); }',
  '.map-marked { fill: none; stroke: var(--markup); stroke-width: 3.6; stroke-linejoin: round; }',
  '.map-ring { fill: none; stroke: var(--markup); stroke-width: 2; }',
].join('\n');

const CARD_BOX = { x: 0, y: 270, width: 1200, height: 340 };

export function mapCard(slug?: StateSlug): string {
  const scale = Math.min(CARD_BOX.width / OUTLINE_SIZE.width, CARD_BOX.height / OUTLINE_SIZE.height);
  const left = CARD_BOX.x + (CARD_BOX.width - OUTLINE_SIZE.width * scale) / 2;
  const top = CARD_BOX.y + (CARD_BOX.height - OUTLINE_SIZE.height * scale) / 2;
  const place: Placement = ([x, y]) => [Math.round((left + x * scale) * 10) / 10, Math.round((top + y * scale) * 10) / 10];

  const marked = slug ? [slug] : latestChange('guidelines1to5').states;
  const hatched = slug ? [slug] : STATE_SLUGS;
  const editions = [...new Set(hatched.map((state) => guidelinesOf(state).guidelines1to5.edition))];
  const patternId = (edition: number, mark: boolean) => `card-hatch-${edition}${mark ? '-marked' : ''}`;
  const hatch = (edition: number, mark: boolean) =>
    hatchPattern(patternId(edition, mark), edition, scale * 1.4, mark ? { line: 'map-hatch-marked', dot: 'map-dot-marked' } : undefined);
  const patterns = editions.flatMap((edition) => [hatch(edition, false), hatch(edition, true)]).join('');
  const sheets = hatched
    .map((state) => `<path class="map-state" fill-rule="evenodd" style="fill:url(#${patternId(guidelinesOf(state).guidelines1to5.edition, marked.includes(state))})" d="${statePathData(state, place)}"/>`)
    .join('');
  const outlinesMarked = marked.map((state) => `<path class="map-marked" d="${outlinePathData(state, place)}"/>`).join('');
  const rings = slug && CALLOUTS[slug]?.ringedOnCard
    ? `<circle class="map-ring" cx="${place(labelOf(slug).anchor)[0]}" cy="${place(labelOf(slug).anchor)[1]}" r="34"/>`
    : '';
  return [
    `<defs>${patterns}</defs>`,
    sheets,
    `<path class="map-border" d="${borderPathData('state', place)}"/>`,
    `<path class="map-nation" d="${borderPathData('national', place)}"/>`,
    outlinesMarked,
    rings,
  ].join('');
}

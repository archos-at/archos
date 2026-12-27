import type { GlossarySlug } from '../i18n/knowledge-paths';
import type { Point } from './section-pen';
import { type Align, type Crop, type Note, PLACES, sheet } from './section-places';
import type { Bounds } from './section-sheets';

/** User units per CSS pixel on an assumed stage, so red lines keep their weight whatever the zoom */
export const unitsPerPixel = ([x0, h0, x1, h1]: Crop, width: number, height: number): number => Math.max((x1 - x0) / width, (h1 - h0) / height);

export const HUB_BOUNDS: Bounds = { x0: -5.6, h0: -5.7, x1: 42.4, h1: 18.2 };

export const inside = ([x, h]: Point, [x0, h0, x1, h1]: Crop): boolean => x >= x0 && x <= x1 && h >= h0 && h <= h1;

/** The crop as the CSS variables the stage is placed with: centre and size, y downwards */
export const view = ([x0, h0, x1, h1]: Crop) => ({ cx: (x0 + x1) / 2, cy: -(h0 + h1) / 2, cw: x1 - x0, ch: h1 - h0 });

export const LABELLED = { width: 1072, height: 560 } as const;
export const PINNED = { width: 320, height: 400 } as const;

export interface Stage {
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function onStage([x, h]: Point, crop: Crop, { width, height }: Stage): [number, number] {
  const { cx, cy, cw, ch } = view(crop);
  const scale = Math.min(width / cw, height / ch);
  return [width / 2 + (x - cx) * scale, height / 2 + (-h - cy) * scale];
}

const ADVANCE = 0.56;
const ALIGNED: Record<Align, number> = { start: 0, middle: 0.5, end: 1 };

function around([x, y]: [number, number], width: number, height: number, align: Align): Box {
  const left = x - width * ALIGNED[align];
  return { left, top: y - height / 2, right: left + width, bottom: y + height / 2 };
}

export function noteBox({ at, align = 'start' }: Note, rows: string[], crop: Crop, stage: Stage = LABELLED): Box {
  const max = 320;
  const widths = rows.map((row, i) => row.length * ADVANCE * (i ? 12 : 14));
  const height = widths.reduce((sum, width, i) => sum + (i ? 16 : 20) * Math.max(1, Math.ceil(width / max)), 2);
  return around(onStage(at, crop, stage), Math.min(Math.max(...widths), max) + 8, height, align);
}

export const PANELS: readonly { crop: Crop; holds: (x: number) => boolean }[] = [
  { crop: [-3.8, -5, 23.4, 18], holds: (x) => x <= 22 },
  { crop: [20.4, -6, 43, 12.6], holds: (x) => x > 22 },
];

const CARD = { x: 0, y: 230, width: 1200, height: 400 } as const;

export const SECTION_CARD_CSS = `
.sdc-paper { fill: var(--surface); stroke: none; }
.sdc-poche { fill: var(--ink); stroke: var(--ink); }
.sdc-cut, .sdc-line { fill: none; stroke: var(--ink); }
.sdc-thin { fill: none; stroke: var(--ink-muted); }
.sdc-faint, .sdc-existing { fill: none; stroke: var(--line-strong); }
.sdc-new { fill: none; stroke: var(--markup); }
.sdc-dim, .sdc-stroke, .sdc-heavy, .sdc-hatch { fill: none; stroke: var(--markup); stroke-linejoin: round; }
.sdc-solid { fill: var(--markup); stroke: none; }
`;

const CARD_WEIGHT: Record<string, number> = { paper: 0, poche: 0.6, cut: 3.4, line: 1.5, thin: 0.9, faint: 1, existing: 1, new: 1.5, dim: 1.8, stroke: 3.2, heavy: 5, hatch: 1.2, solid: 0 };

export function sectionCard(slug: GlossarySlug): string | undefined {
  const place = PLACES[slug];
  if (!place) return undefined;
  const [x0, h0, x1, h1] = place.crop;
  const scale = Math.min(CARD.width / (x1 - x0), CARD.height / (h1 - h0));
  const [width, height] = [CARD.width / scale, CARD.height / scale];
  const viewBox = [(x0 + x1 - width) / 2, -(h0 + h1) / 2 - height / 2, width, height].map((value) => value.toFixed(3)).join(' ');
  const path = (kind: string, d: string) => `<path class="sdc-${kind}" stroke-width="${(CARD_WEIGHT[kind] / scale).toFixed(4)}" d="${d}"/>`;
  const body = [...sheet(place.sheet, place).layers.map(({ ink, d }) => path(ink, d)), ...place.marks.map(({ kind, d }) => path(kind, d))].join('');
  return `<svg x="${CARD.x}" y="${CARD.y}" width="${CARD.width}" height="${CARD.height}" viewBox="${viewBox}">${body}</svg>`;
}

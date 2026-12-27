import type { GlossarySlug } from '../i18n/knowledge-paths';
import { CARPORT, HOUSE_BOUNDS, houseLayers, terraceUnit, WINDOWS_EAST } from './section-house';
import { CEILING_DG, CEILING_FROM, CEILING_TO, DEPTH, FIRE_WALL_TOP, flights, FLOOR, RIDGE, roofTop, roofUnder, SLAB, STEP, WALL_HEIGHT, X } from './section-measures';
import { circle, dashed, dashedPath, dimensionAcross, dimensionUp, hatch, type Layer, line, type Point, poly, rect, shape } from './section-pen';
import { FLAT_DOOR, KITCHEN_WINDOW, SCREEN_FACE, SHELF_FACE } from './section-rooms';
import { BAUKLASSEN, type Bounds, ENVELOPE_PROFILE, FRONT, iso, NEW_ROOF, NEW_WALLS, oblique, opening, PLAN, PLOT, SHEET_OF_LAW, SHEETS, slab, SLABS, stackAt, STACKS } from './section-sheets';
import { panel } from './section-space';

export type SheetId = 'house' | keyof typeof SHEETS;

export function sheet(id: SheetId, { courtyard = true } = {}): { bounds: Bounds; layers: Layer[] } {
  if (id === 'house') return { bounds: HOUSE_BOUNDS, layers: houseLayers({ courtyard }) };
  const { bounds, layers } = SHEETS[id];
  return { bounds, layers: layers() };
}

export type MarkKind = 'dim' | 'stroke' | 'heavy' | 'hatch' | 'solid' | 'paper';

export interface Mark {
  kind: MarkKind;
  d: string;
}

export type Align = 'start' | 'middle' | 'end';
export type Tone = 'markup' | 'ink' | 'muted';

export interface Note {
  key: string;
  at: Point;
  align?: Align;
  tone?: Tone;
  to?: Point;
  pin?: Point | null;
}

export const pinOf = ({ pin, to, at }: Note): Point | undefined => (pin === null ? undefined : (pin ?? to ?? at));

/** Left, bottom, right, top */
export type Crop = readonly [number, number, number, number];

export interface Place {
  sheet: SheetId;
  courtyard?: boolean;
  crop: Crop;
  phone: Crop;
  marks: Mark[];
  notes: Note[];
}

const dim = (d: string): Mark => ({ kind: 'dim', d });
const stroke = (d: string): Mark => ({ kind: 'stroke', d });
const heavy = (d: string): Mark => ({ kind: 'heavy', d });
const hatched = (d: string): Mark => ({ kind: 'hatch', d });
const solid = (d: string): Mark => ({ kind: 'solid', d });

const room = (x0: number, floor: number, x1: number, height = 3.06 - SLAB.total): string => rect(x0, floor, x1, floor + height);

const STOREY_BANDS = [
  [FLOOR.eg, FLOOR.og1 - SLAB.total],
  [FLOOR.og1, FLOOR.og2 - SLAB.total],
  [FLOOR.og2, FLOOR.dg - SLAB.total],
  [FLOOR.dg, CEILING_DG],
] as const;

const WALK = 0.12;

export const ESCAPE: Point[] = (() => {
  const stair = flights()
    .filter(({ storey }) => storey !== 'kg')
    .flatMap(({ profile, cut, risers, riser }) => {
      const [first, last] = [profile[0], profile[profile.length - 1]];
      const step = cut ? -STEP.tread : STEP.tread;
      const nosings: Point[] = [first, [first[0] + step * (risers - 1), first[1] + riser * (risers - 1)], last];
      return nosings.map(([x, h]) => [x, h + WALK] as Point);
    });
  return [...stair].reverse();
})();

const escapeMarks = (): Mark[] => {
  const floor = FLOOR.og2 + WALK;
  const start: Point = [19.7, floor];
  const landing: Point = [10.2, floor];
  const flight = ESCAPE.filter(([, h]) => h <= floor + 0.01);
  return [
    solid(circle(start[0], start[1], 0.2)),
    stroke(poly([start, [15.05, floor]])),
    stroke(dashedPath([[15.05, floor], landing], 0.32, 0.2)),
    stroke(poly([landing, ...flight])),
    stroke(poly([flight[flight.length - 1], [10.3, WALK]])),
    stroke(dashedPath([[10.3, WALK], [13.2, WALK]], 0.32, 0.2)),
    stroke(poly([[13.2, WALK], [36.6, WALK]])),
    solid(shape([[36.6, WALK + 0.28], [37.2, WALK], [36.6, WALK - 0.28]])),
  ];
};

const LIFT_LINE = 11.45;

const flatDoor = (floor: number): Point[] => panel(FLAT_DOOR.x0, floor, FLAT_DOOR.x1, floor + FLAT_DOOR.height, FLAT_DOOR.z);

const accessMarks = (): Mark[] => {
  const ground = WALK;
  const upstairs = FLOOR.og2 + WALK;
  const door = flatDoor(FLOOR.og2);
  const threshold: Point = [(door[0][0] + door[1][0]) / 2, door[0][1] + 0.08];
  return [
    solid(circle(36.4, ground, 0.2)),
    stroke(poly([[36.4, ground], [13.2, ground]])),
    stroke(dashedPath([[13.2, ground], [LIFT_LINE, ground]], 0.32, 0.2)),
    stroke(poly([[LIFT_LINE, ground], [LIFT_LINE, upstairs]])),
    stroke(dashedPath([[LIFT_LINE, upstairs], [13.4, upstairs]], 0.32, 0.2)),
    stroke(poly([[13.4, upstairs], threshold])),
    solid(shape([[threshold[0] - 0.12, threshold[1] + 0.3], [threshold[0], threshold[1] + 0.02], [threshold[0] + 0.12, threshold[1] + 0.3]])),
    dim(shape(door)),
    dim(rect(X.east0 - 0.02, 0.02, X.east + 0.02, WINDOWS_EAST[0].head)),
  ];
};

const STAIR_WALL = (X.stair0 + X.stair1) / 2;
const SHAFT_WALL = (X.shaft1 + X.lift1) / 2;
const LIFT_HEAD = FLOOR.dg + 3.62;
export const COMPARTMENT: Point[] = [
  [0.15, -0.2],
  [STAIR_WALL, -0.2],
  [STAIR_WALL, CEILING_DG + 0.3],
  [X.lift0 - 0.1, CEILING_DG + 0.3],
  [X.lift0 - 0.1, LIFT_HEAD + 0.12],
  [SHAFT_WALL, LIFT_HEAD + 0.12],
  [SHAFT_WALL, -0.2],
  [20.45, -0.2],
  [20.45, roofUnder(20.2) + 0.2],
  [10.25, RIDGE - 0.25],
  [0.15, roofUnder(0.3) + 0.2],
];

export const ENVELOPE: Point[] = [
  [0.15, -0.47],
  [20.54, -0.47],
  [20.54, roofUnder(20.2) + 0.2],
  [CEILING_TO, CEILING_DG + 0.31],
  [X.lift1 - 0.1, CEILING_DG + 0.31],
  [X.lift1 - 0.1, 13.03],
  [X.lift0 + 0.1, 13.03],
  [X.lift0 + 0.1, CEILING_DG + 0.31],
  [CEILING_FROM, CEILING_DG + 0.31],
  [0.15, roofUnder(0.3) + 0.2],
  [0.15, -0.47],
];

const balcony = (floor: number) => ({
  rail: [floor, floor + 1] as const,
  marks: [heavy(line(21.99, floor + 1, 22.13, floor + 1) + line(22.06, floor, 22.06, floor + 1)), dim(dimensionUp(22.75, floor, floor + 1, 0.14) + dashed([21.0, floor], [22.95, floor], 0.14, 0.08))],
});

const carportRoof = shape([
  [CARPORT.from - 0.02, CARPORT.top + 0.06],
  [CARPORT.to + 0.02, CARPORT.top - 0.02],
  [CARPORT.to, CARPORT.top - 0.28],
  [CARPORT.from, CARPORT.top - 0.2],
]);

const KITCHEN_GLASS = panel(KITCHEN_WINDOW.x0, FLOOR.og2 + KITCHEN_WINDOW.sill, KITCHEN_WINDOW.x1, FLOOR.og2 + KITCHEN_WINDOW.head, DEPTH.building);

function terraceMarks(): Mark[] {
  const { front, roof } = terraceUnit(1);
  const [a, b] = [front[0], front[1]];
  return [
    heavy(poly([a, front[3], roof[3]]) + poly([b, front[2], roof[2]])),
    stroke(poly([front[3], front[2]]) + poly([roof[3], roof[2]]) + dashed(a, b, 0.2, 0.12)),
  ];
}

const windowMarks = (): Mark[] => {
  const raw = opening(0);
  return [
    heavy(rect(raw.x0, raw.h0, raw.x1, raw.h1)),
    dim(dimensionAcross(0.34, raw.x0, raw.x1, 0.09) + dimensionUp(-0.32, raw.h0, raw.h1, 0.09) + line(raw.x0, raw.h0 - 0.05, raw.x0, 0.24) + line(raw.x1, raw.h0 - 0.05, raw.x1, 0.24)),
    dim(dashed([raw.x1 + 0.04, raw.h1], [2.55, raw.h1], 0.08, 0.06) + dashed([raw.x1 + 0.04, raw.h0], [2.55, raw.h0], 0.08, 0.06)),
    heavy(line(2.55, raw.h1, 2.8, raw.h1) + line(2.55, raw.h0, 2.8, raw.h0)),
    heavy(line(0, -0.3, 0, -0.73)),
  ];
};

const ZONING_DIMENSION = -2;

const zoningMarks = (): Mark[] => {
  const { building, permitted, roof, width } = PLOT;
  const at = (y: number) => ENVELOPE_PROFILE.map(([x, z]) => oblique(x, y, z));
  const [front, back] = [at(0), at(width)];
  const along = (i: number) => line(...front[i], ...back[i]);
  return [
    stroke(poly(front) + poly(back.slice(2)) + [1, 2, 3, 4, 5].map(along).join('')),
    dim(dashedPath(back.slice(1, 3), 0.5, 0.3)),
    heavy(dashed(oblique(building, -3.5, 0), oblique(building, width + 9, 0), 1.2, 0.5)),
    dim(dimensionUp(ZONING_DIMENSION, 0, permitted, 0.4) + dimensionUp(ZONING_DIMENSION, permitted, permitted + roof, 0.4) + line(ZONING_DIMENSION - 0.3, permitted, -0.3, permitted) + line(ZONING_DIMENSION - 0.3, permitted + roof, roof - 0.3, permitted + roof)),
  ];
};

const bauklasseMarks = (): Mark[] => {
  const { from, eave } = FRONT;
  const band = BAUKLASSEN[2];
  return [
    heavy(line(-4, band.max, 40.6, band.max)),
    heavy(line(-4, band.min, 40.6, band.min)),
    stroke(dimensionUp(from - 1.4, 0, eave, 0.6) + line(from - 1.7, eave, from, eave)),
  ];
};

const slabMarks = (): Mark[] =>
  Array.from({ length: SLABS.storeys }, (_, i) => {
    const faces = slab(i);
    const outline = faces.top + faces.front + faces.side;
    return [{ kind: 'paper' as const, d: outline }, stroke(outline)];
  }).flat();

const submissionMarks = (): Mark[] => [
  ...NEW_WALLS.map(([x0, h0, x1, h1]) => solid(rect(x0, h0, x1, h1))),
  stroke(shape(NEW_ROOF)),
  hatched(hatch(27 + 1.2, 8, 27 + 6.2, 16.4, 1.4)),
  stroke(rect(27 + 1.2, 8, 27 + 6.2, 16.4)),
];

const registryMarks = (): Mark[] => {
  const [x, y] = stackAt(1);
  const { width, height, pulled } = SHEET_OF_LAW;
  const [px, py] = [x + 0.35, y + pulled];
  return [
    { kind: 'paper', d: rect(px, py, px + width, py + height) },
    stroke(rect(px, py, px + width, py + height)),
    dim(line(px + 0.25, py + height - 0.4, px + 1.25, py + height - 0.4) + Array.from({ length: 7 }, (_, row) => line(px + 0.25, py + height - 0.8 - row * 0.24, px + width - 0.3 - ((row * 3) % 4) * 0.18, py + height - 0.8 - row * 0.24)).join('')),
  ];
};

const stairMarks = (): Mark[] => {
  const all = flights().filter(({ storey }) => storey !== 'kg');
  return [...all.map((flight) => (flight.cut ? heavy(poly(flight.profile)) : stroke(poly(flight.profile))))];
};

const stacksCaption = (): Note[] =>
  STACKS.map((key, i) => ({ key, at: [stackAt(i)[0] + SHEET_OF_LAW.width / 2, stackAt(i)[1] - 0.5] as Point, align: 'middle' as const, tone: key === 'wien' ? ('markup' as const) : ('ink' as const) }));

export const PLACES: Record<GlossarySlug, Place> = {
  gebaeudeklasse: {
    sheet: 'house',
    crop: [-6, -5, 30, 18.6],
    phone: [-0.6, -4, 25.8, 18],
    marks: [
      heavy(poly([[0, 0], [0, FIRE_WALL_TOP], [0.3, FIRE_WALL_TOP], [0.3, roofTop(0.3)], [10.25, RIDGE], [21.15, roofTop(21.15)], [20.65, roofTop(21.15) - 0.45], [20.65, 0]])),
      dim(dimensionUp(23.6, 0, FLOOR.dg, 0.3) + dashed([20.2, FLOOR.dg], [23.9, FLOOR.dg], 0.3, 0.16)),
    ],
    notes: [
      { key: 'storeys', at: [24.1, 4.8], tone: 'markup' },
    ],
  },
  fluchtniveau: {
    sheet: 'house',
    crop: [-4.5, -4.4, 36.2, 17],
    phone: [8, -2.2, 29, 15],
    marks: [
      dim(dashed([8.77, FLOOR.dg], [24.4, FLOOR.dg], 0.4, 0.22) + dashed([22.2, 0], [24.4, 0], 0.4, 0.22)),
      heavy(line(12.65, FLOOR.dg, 20.2, FLOOR.dg)),
      stroke(dimensionUp(23.8, 0, FLOOR.dg, 0.45)),
    ],
    notes: [
      { key: 'height', at: [24.4, 5], tone: 'markup' },
      { key: 'top', at: [24.4, 10.3], tone: 'muted' },
      { key: 'ground', at: [24.4, -1.6], tone: 'muted' },
    ],
  },
  'oberirdisches-geschoss': {
    sheet: 'house',
    crop: [-4.5, -4.4, 31, 16.8],
    phone: [-0.8, -4.4, 26.2, 17],
    marks: [
      ...STOREY_BANDS.map(([h0, h1], i) => stroke(i === 3 ? shape([[0.3, FLOOR.dg], [20.2, FLOOR.dg], [20.2, roofUnder(20.2)], [CEILING_TO, CEILING_DG], [CEILING_FROM, CEILING_DG], [0.3, roofUnder(0.3)]]) : rect(0.3, h0, 20.2, h1))),
      ...STOREY_BANDS.map(([h0, h1]) => dim(dimensionUp(23.2, h0, h1, 0.3))),
    ],
    notes: [
      ...STOREY_BANDS.map(([h0, h1], i) => ({ key: `level${i + 1}`, at: [23.8, (h0 + h1) / 2] as Point, tone: 'markup' as const })),
      { key: 'cellar', at: [23.8, -1.8], tone: 'muted' },
      { key: 'rule', pin: null, at: [23.8, 14.6], tone: 'muted' },
    ],
  },
  reihenhaus: {
    sheet: 'house',
    courtyard: false,
    crop: [17.5, -2.2, 36.5, 11.6],
    phone: [20.4, -2.6, 31.6, 11.2],
    marks: terraceMarks(),
    notes: [
      { key: 'units', at: [25.2, 9.5], pin: [24.4, 6.6], align: 'middle', tone: 'markup' },
      { key: 'wall', at: [30.6, 4.4], to: [26.74, 3.6], tone: 'ink' },
      { key: 'door', at: [24.5, -1.2], to: [24.52, 1.1], align: 'middle', tone: 'ink' },
    ],
  },
  brandabschnitt: {
    sheet: 'house',
    crop: [-6.5, -2.4, 27.5, 18.2],
    phone: [-0.8, -5, 21.6, 19],
    marks: [
      heavy(shape(COMPARTMENT)),
      heavy(line(0.15, roofTop(0.3), 0.15, FIRE_WALL_TOP)),
      dim(dimensionUp(-0.55, roofTop(0.3), FIRE_WALL_TOP, 0.14)),
    ],
    notes: [
      { key: 'wall', pin: [0.15, 10.9], at: [-0.9, 13], align: 'end', tone: 'markup' },
      { key: 'compartment', at: [22, 13.6], to: [18, roofUnder(18) + 0.2], tone: 'markup' },
      { key: 'floor', at: [-0.9, 6.26], to: [1.6, 6.26], align: 'end', tone: 'ink' },
    ],
  },
  fluchtweg: {
    sheet: 'house',
    crop: [-1.5, -3.4, 39.5, 13.6],
    phone: [4.4, -2.4, 22.4, 13.4],
    marks: escapeMarks(),
    notes: [
      { key: 'start', at: [20.9, 7.9], to: [19.8, 6.75], tone: 'markup' },
      { key: 'limit', pin: [12.6, FLOOR.og2 + WALK], at: [28, 10.6], align: 'middle', tone: 'ink' },
      { key: 'exit', at: [22.4, -1.6], to: [20.9, WALK], tone: 'ink' },
      { key: 'safe', pin: null, at: [37.2, 2.6], align: 'middle', tone: 'ink' },
    ],
  },
  aufenthaltsraum: {
    sheet: 'house',
    crop: [-1.5, 3.6, 33, 12.4],
    phone: [-0.4, 1.4, 21, 14.6],
    marks: [
      stroke(room(0.34, FLOOR.og2 + 0.04, 3.36, 2.58)),
      stroke(room(15.81, FLOOR.og2 + 0.04, 20.16, 2.58)),
      hatched(hatch(0.34, FLOOR.og2 - 0.14, 3.36, FLOOR.og2 - 0.02, 0.2) + hatch(15.81, FLOOR.og2 - 0.14, 20.16, FLOOR.og2 - 0.02, 0.2)),
    ],
    notes: [
      { key: 'bedroom', at: [1.85, 8.5], align: 'middle', tone: 'markup' },
      { key: 'living', at: [18, 8.5], align: 'middle', tone: 'markup' },
      { key: 'bath', at: [1.9, 10.5], to: [4.26, 8.6], align: 'middle', tone: 'muted' },
      { key: 'store', at: [14.2, 10.6], to: [13.2, 8.6], align: 'middle', tone: 'muted' },
      { key: 'hall', at: [15.1, 5.2], to: [15.1, 6.8], align: 'middle', tone: 'muted' },
      { key: 'rule', pin: null, at: [22.4, 11], tone: 'ink' },
    ],
  },
  belichtungsflaeche: {
    sheet: 'house',
    crop: [12, 5.8, 25.6, 11.2],
    phone: [15, 5.6, 22, 11],
    marks: [
      heavy(line(20.4, FLOOR.og2 + 0.06, 20.4, FLOOR.og2 + 2.26)),
      stroke(shape(KITCHEN_GLASS)),
      hatched(hatch(KITCHEN_GLASS[0][0], KITCHEN_GLASS[0][1], KITCHEN_GLASS[2][0], KITCHEN_GLASS[2][1], 0.22)),
    ],
    notes: [
      { key: 'opening', at: [21.9, 10.4], to: [20.4, 8.4], tone: 'markup' },
    ],
  },
  raumhoehe: {
    sheet: 'house',
    crop: [13.2, 2.55, 23.4, 6.75],
    phone: [15.2, 2.2, 21.2, 7.2],
    marks: [
      stroke(dimensionUp(18.0, FLOOR.og1, FLOOR.og2 - SLAB.total, 0.16)),
      heavy(line(15.8, FLOOR.og1, 20.2, FLOOR.og1) + line(15.8, FLOOR.og2 - SLAB.total, 20.2, FLOOR.og2 - SLAB.total)),
      dim(dimensionUp(15.45, FLOOR.og1 - SLAB.total, FLOOR.og1 - SLAB.buildUp, 0.08) + dimensionUp(15.45, FLOOR.og1 - SLAB.buildUp, FLOOR.og1, 0.08)),
    ],
    notes: [
      { key: 'clear', at: [18.2, 4.85], tone: 'markup' },
      { key: 'finish', at: [16.3, 2.78], to: [15.45, 3.33], align: 'start', tone: 'ink' },
      { key: 'slab', pin: null, at: [14.3, 2.82], to: [15.45, 3.12], align: 'middle', tone: 'ink' },
      { key: 'rule', pin: null, at: [16.1, 5.5], tone: 'muted' },
    ],
  },
  rohbaulichte: {
    sheet: 'window',
    crop: [-1.4, -1.15, 4.1, 2.95],
    phone: [-0.65, -1.2, 3.55, 2.95],
    marks: windowMarks(),
    notes: [
      { key: 'raw', at: [0.68, 0.2], align: 'middle', tone: 'markup' },
      { key: 'rawHeight', at: [-0.42, 1.63], align: 'end', tone: 'markup' },
      { key: 'clear', at: [1.78, 1.9], tone: 'ink', to: [1.6, 1.63] },
      { key: 'finished', at: [2.05, -0.36], tone: 'muted', to: [1.345, 0.915] },
      { key: 'jamb', at: [0.68, -0.5], to: [0.02, -0.4], tone: 'ink' },
      { key: 'section', at: [3.14, 1.63], tone: 'muted' },
    ],
  },
  stiege: {
    sheet: 'house',
    crop: [0.2, -0.5, 15.8, 7.1],
    phone: [4.8, -0.6, 11, 10],
    marks: stairMarks(),
    notes: [
      { key: 'step', at: [9.15, 5.5], to: [8.2, 3.91], tone: 'markup' },
      { key: 'landing', at: [5.85, 3.2], pin: [5.85, 1.7], align: 'middle', tone: 'ink' },
    ],
  },
  absturzsicherung: {
    sheet: 'house',
    crop: [17.4, 5.55, 26.4, 8.75],
    phone: [19.6, 4.4, 23.8, 9.2],
    marks: balcony(FLOOR.og2).marks,
    notes: [
      { key: 'height', at: [23.05, 6.96], tone: 'markup' },
      { key: 'standing', at: [23.05, 5.95], tone: 'muted', to: [21.6, 6.45] },
    ],
  },
  barrierefreiheit: {
    sheet: 'house',
    courtyard: false,
    crop: [3, -3.2, 39.5, 11.2],
    phone: [9.4, -3, 25.4, 11.4],
    marks: accessMarks(),
    notes: [
      { key: 'street', pin: [24.4, WALK], at: [35.4, -1.6], align: 'middle', tone: 'markup' },
      { key: 'door', at: [22.6, 4.3], to: [20.5, 1.8], tone: 'ink' },
      { key: 'lift', at: [10.5, 4.7], to: [LIFT_LINE, 4.7], align: 'end', tone: 'ink' },
      { key: 'flat', at: [14.43, 8.62], pin: [14.43, 7.3], align: 'middle', tone: 'ink' },
      { key: 'level', pin: [12.2, WALK], at: [27.5, -1.6], align: 'middle', tone: 'muted' },
    ],
  },
  waermeschutz: {
    sheet: 'house',
    crop: [-6, -3.4, 30, 17.6],
    phone: [-0.6, -3.6, 21.6, 18.4],
    marks: [heavy(poly(ENVELOPE))],
    notes: [
      { key: 'warm', at: [7.9, 11], align: 'middle', tone: 'markup' },
      { key: 'cold', at: [17.2, -0.9], align: 'middle', tone: 'muted' },
      { key: 'attic', at: [10.25, 14.1], align: 'middle', tone: 'muted' },
      { key: 'line', at: [23.4, 12.2], to: [20.54, 10.4], tone: 'ink' },
    ],
  },
  'oib-richtlinien': {
    sheet: 'house',
    crop: [-2.5, -0.6, 8.5, 3.4],
    phone: [0, -0.8, 5, 4],
    marks: [heavy(shape(SHELF_FACE))],
    notes: [],
  },
  ris: {
    sheet: 'registry',
    crop: [-0.9, -1.5, 14.8, 8.8],
    phone: [-0.3, -1.3, 14.2, 8.3],
    marks: registryMarks(),
    notes: [...stacksCaption(), { key: 'sheet', at: [5.6, 8], tone: 'markup', to: [5.3, 7.5] }],
  },
  einreichplan: {
    sheet: 'submission',
    crop: [-6, -7.5, 41.2, 19.5],
    phone: [-5.8, -7.4, 41, 19.4],
    marks: submissionMarks(),
    notes: [
      { key: 'plankopf', at: [26.5, -1.35], tone: 'ink' },
      { key: 'scale', pin: null, at: [26.5, -3.2], tone: 'ink' },
      { key: 'author', pin: null, at: [26.5, -4.65], tone: 'muted' },
      { key: 'owner', pin: null, at: [26.5, -5.95], tone: 'muted' },
      { key: 'number', pin: null, at: [34.1, -4.65], tone: 'muted' },
      { key: 'site', at: [31.7, 18], align: 'middle', tone: 'muted' },
      { key: 'new', at: [10.3, 17.6], align: 'middle', tone: 'markup' },
      { key: 'old', at: [10.3, -5.8], align: 'middle', tone: 'muted' },
    ],
  },
  bebauungsplan: {
    sheet: 'zoning',
    crop: [-10, -4.6, 51, 27.2],
    phone: [-4.8, -4.6, 42.8, 26.6],
    marks: zoningMarks(),
    notes: [
      { key: 'height', at: [ZONING_DIMENSION - 1, PLOT.permitted / 2], align: 'end', tone: 'markup' },
      { key: 'roof', at: [29.4, 23.8], pin: [ZONING_DIMENSION, PLOT.permitted + PLOT.roof / 2], tone: 'ink' },
      { key: 'line', at: [oblique(PLOT.building, -3.5, 0)[0], -2.6], align: 'middle', tone: 'markup' },
      { key: 'street', at: [oblique(PLOT.street, -2, 0)[0] + 1, -2.6], align: 'middle', tone: 'muted' },
      { key: 'zone', pin: null, at: [36, 14.4], tone: 'ink' },
    ],
  },
  bauklasse: {
    sheet: 'street',
    crop: [-5, -2.6, 51, 31.2],
    phone: [6, -3, 49, 31.8],
    marks: bauklasseMarks(),
    notes: [
      ...BAUKLASSEN.map(({ key, max }) => ({ key, at: [44, max] as Point, pin: (key === 'II' ? [46.6, max] : [44, max]) as Point, tone: key === 'III' ? ('markup' as const) : ('muted' as const) })),
      { key: 'VI', at: [44, 29], pin: [46.6, 29], tone: 'muted' },
      { key: 'house', at: [FRONT.from - 1.8, 10.5], align: 'end', tone: 'markup' },
      { key: 'source', pin: null, at: [4, 27.4], tone: 'muted' },
    ],
  },
  geschossflaechenzahl: {
    sheet: 'slabs',
    crop: [-19, -31, 55, 14],
    phone: [-20, -34, 57, 18],
    marks: slabMarks(),
    notes: [
      { key: 'slabs', at: [iso(SLABS.shift[0], SLABS.shift[1], 0)[0], iso(SLABS.shift[0], SLABS.shift[1], (SLABS.storeys - 1) * SLABS.gap)[1] + 2.4], align: 'middle', tone: 'markup' },
      { key: 'plot', at: [iso(17, 9, 0)[0], -29], to: iso(17, 17, 0), align: 'middle', tone: 'ink' },
      { key: 'ratio', pin: null, at: [-16, 8], tone: 'ink' },
    ],
  },
  abstandsflaechen: {
    sheet: 'house',
    courtyard: false,
    crop: [17, -3.2, 40, 13.6],
    phone: [18.6, -3.4, 36.2, 14.6],
    marks: [
      hatched(hatch(X.east, -0.6, X.boundary, 0, 0.45)),
      heavy(line(X.east, 0, X.boundary, 0) + line(X.east, -0.6, X.boundary, -0.6)),
      stroke(dimensionUp(23.3, 0, WALL_HEIGHT, 0.4) + dashed([X.east, WALL_HEIGHT], [23.6, WALL_HEIGHT], 0.3, 0.16)),
      dim(dimensionAcross(-1.5, X.east, X.boundary, 0.4)),
      dim(dashed([X.boundary, -1.8], [X.boundary, 4], 0.4, 0.2)),
    ],
    notes: [
      { key: 'height', at: [23.9, 7.2], tone: 'markup' },
      { key: 'strip', at: [27.6, -2.4], align: 'middle', tone: 'markup' },
      { key: 'boundary', at: [34.9, 6.2], align: 'middle', tone: 'ink' },
      { key: 'rule', pin: null, at: [30, 11.6], align: 'middle', tone: 'muted' },
    ],
  },
  flugdach: {
    sheet: 'house',
    crop: [20.4, -1.3, 33.8, 4.9],
    phone: [23.2, -2.4, 30.2, 5.8],
    marks: [solid(carportRoof), heavy(carportRoof)],
    notes: [
      { key: 'roof', at: [26.7, 4], align: 'middle', tone: 'markup' },
      { key: 'posts', at: [26.7, -1.05], align: 'middle', tone: 'muted' },
    ],
  },
  'brutto-grundflaeche': {
    sheet: 'plan',
    crop: [-4.2, -3, 23.8, 17.8],
    phone: [-4.8, -3.2, 24.4, 17.4],
    marks: [heavy(rect(0, 0, PLAN.width, PLAN.depth)), dim(dimensionAcross(-1.3, 0, PLAN.width, 0.3) + dimensionUp(-2.8, 0, PLAN.depth, 0.3))],
    notes: [
      { key: 'width', at: [10.3, -2], align: 'middle', tone: 'markup' },
      { key: 'depth', at: [-3.1, 7], align: 'end', tone: 'markup' },
      { key: 'area', at: [10.3, 15.3], align: 'middle', tone: 'markup' },
      { key: 'cut', at: [22.6, 6.8], align: 'middle', tone: 'muted' },
    ],
  },
};

const TITLE = { x0: 36.6, x1: 41.6, h0: -5.3, h1: -2.7, split: 39.8 } as const;

export const SPOTS: Record<GlossarySlug, Point> = {
  gebaeudeklasse: [10.25, 17.2],
  waermeschutz: [3.2, roofTop(3.2) + 1.0],
  bebauungsplan: [17.3, roofTop(17.3) + 1.0],
  brandabschnitt: [-1.5, 13.3],
  'brutto-grundflaeche': [-2.4, 7.9],
  geschossflaechenzahl: [-2.4, 4.75],
  'oberirdisches-geschoss': [-2.4, 1.6],
  aufenthaltsraum: [1.9, 8.6],
  'oib-richtlinien': [1.2, 1.5],
  ris: [3.4, 2.0],
  stiege: [7.6, 4.8],
  fluchtweg: [9.4, 1.4],
  barrierefreiheit: [11.6, 5.4],
  belichtungsflaeche: [(KITCHEN_GLASS[0][0] + KITCHEN_GLASS[1][0]) / 2, (KITCHEN_GLASS[0][1] + KITCHEN_GLASS[2][1]) / 2],
  raumhoehe: [18.7, 5.3],
  rohbaulichte: [21.4, 8.1],
  absturzsicherung: [23.0, 6.9],
  fluchtniveau: [23.9, FLOOR.dg],
  bauklasse: [22.7, 11.6],
  reihenhaus: [25.2, 6.5],
  flugdach: [27.6, 3.5],
  abstandsflaechen: [27.6, -1.0],
  einreichplan: [TITLE.x0 - 0.8, -4.0],
};

const writing = (x: number, h: number, lengths: number[]): string => lengths.map((length, i) => line(x, h - i * 0.32, x + length, h - i * 0.32)).join('');
export const TITLE_BLOCK = {
  frame: rect(TITLE.x0, TITLE.h0, TITLE.x1, TITLE.h1),
  rules: line(TITLE.x0, -3.7, TITLE.x1, -3.7) + line(TITLE.x0, -4.5, TITLE.x1, -4.5) + line(TITLE.split, TITLE.h0, TITLE.split, -3.7),
  writing: writing(36.85, -3.05, [2.6, 1.7]) + writing(36.85, -3.95, [1.9]) + writing(36.85, -4.75, [1.4, 2.1]) + writing(40.05, -3.95, [1.1]) + writing(40.05, -4.75, [0.8]),
};

const OVERVIEW_MARKS: Partial<Record<GlossarySlug, Mark[]>> = {
  rohbaulichte: [heavy(rect(X.east0 - 0.04, WINDOWS_EAST[2].floor, X.east + 0.04, WINDOWS_EAST[2].floor + WINDOWS_EAST[2].head))],
  ris: [heavy(shape(SCREEN_FACE))],
  einreichplan: [heavy(TITLE_BLOCK.frame), stroke(TITLE_BLOCK.rules)],
  bebauungsplan: [
    heavy(dashedPath([[0, 0], [0, 12], [5, 17], [15.65, 17], [20.65, 12], [20.65, 0]], 0.5, 0.3)),
    dim(dashed([0, 12], [20.65, 12], 0.5, 0.3)),
  ],
  bauklasse: [stroke(dashed([-1, 9], [24, 9], 0.6, 0.35) + dashed([-1, 16], [24, 16], 0.6, 0.35)), heavy(dimensionUp(21.6, 0, WALL_HEIGHT, 0.35))],
  geschossflaechenzahl: STOREY_BANDS.map((_, i) => solid(rect(0.3, [FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg][i] - SLAB.total, 20.2, [FLOOR.eg, FLOOR.og1, FLOOR.og2, FLOOR.dg][i]))),
  'brutto-grundflaeche': [heavy(rect(0, FLOOR.og2 - SLAB.total, X.east, FLOOR.dg - SLAB.total)), hatched(hatch(0, FLOOR.og2 - SLAB.total, X.east, FLOOR.dg - SLAB.total, 0.7))],
};

export const overviewMarks = (slug: GlossarySlug): Mark[] => OVERVIEW_MARKS[slug] ?? PLACES[slug].marks;

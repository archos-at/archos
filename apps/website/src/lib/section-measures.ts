import type { Ink, Point } from './section-pen';

/** In metres: x along the cut, h above the finished ground, z into the depth behind the cut */
export const STEP = { tread: 0.29, nosing: 0.02 } as const;

export const STOREYS = [
  { id: 'kg', floor: -3.06, height: 3.06, risersPerFlight: 9 },
  { id: 'eg', floor: 0, height: 3.4, risersPerFlight: 10 },
  { id: 'og1', floor: 3.4, height: 3.06, risersPerFlight: 9 },
  { id: 'og2', floor: 6.46, height: 3.06, risersPerFlight: 9 },
] as const;

export const FLOOR = { kg: -3.06, eg: 0, og1: 3.4, og2: 6.46, dg: 9.52 } as const;

export const SLAB = { buildUp: 0.15, total: 0.4 } as const;

export const X = {
  west: 0,
  fireInner: 0.3,
  room1: 3.4,
  bath0: 3.52,
  stair0: 5,
  stair1: 5.25,
  half: 6.45,
  landing: 8.77,
  lift0: 10.55,
  shaft0: 10.75,
  shaft1: 12.45,
  lift1: 12.65,
  store1: 13.75,
  hall0: 13.87,
  hall1: 15.65,
  living0: 15.77,
  east0: 20.2,
  east: 20.65,
  balcony: 22.15,
  boundary: 34.6,
} as const;

export const DEPTH = { building: 7.95, wall: 0.45 } as const;

export const ROOF = {
  pitch: 0.488,
  thickness: 0.45,
  knee: 1.3,
  ceiling: 2.66,
  overhang: 0.5,
} as const;

export const EAVE_INNER = FLOOR.dg + ROOF.knee;
export const MIDDLE = (X.fireInner + X.east0) / 2;

export const roofUnder = (x: number): number => EAVE_INNER + (x <= MIDDLE ? x - X.fireInner : X.east0 - x) * ROOF.pitch;
export const roofTop = (x: number): number => roofUnder(x) + ROOF.thickness;

export const RIDGE = roofTop(MIDDLE);
export const WALL_HEIGHT = roofTop(X.east);
export const FIRE_WALL_TOP = roofTop(X.fireInner) + 0.35;
export const CEILING_DG = FLOOR.dg + ROOF.ceiling;
export const CEILING_FROM = X.fireInner + (CEILING_DG - EAVE_INNER) / ROOF.pitch;
export const CEILING_TO = X.east0 - (CEILING_DG - EAVE_INNER) / ROOF.pitch;

export const EDGE: Ink = 'thin';
export const GRAIN: Ink = 'faint';

export interface Flight {
  storey: (typeof STOREYS)[number]['id'];
  cut: boolean;
  from: Point;
  to: Point;
  risers: number;
  riser: number;
  profile: Point[];
}

export function flights(): Flight[] {
  return STOREYS.flatMap(({ id, floor, height, risersPerFlight: n }) => {
    const riser = height / (2 * n);
    const start = X.half + (n - 1) * STEP.tread;
    const middle = floor + n * riser;
    const climb = (x0: number, h0: number, direction: 1 | -1): Point[] => {
      const points: Point[] = [[x0, h0]];
      for (let i = 0; i < n; i++) {
        const x = x0 + direction * i * STEP.tread;
        points.push([x, h0 + (i + 1) * riser]);
        if (i < n - 1) points.push([x + direction * STEP.tread, h0 + (i + 1) * riser]);
      }
      return points;
    };
    return [
      { storey: id, cut: true, from: [start, floor] as Point, to: [X.half, middle] as Point, risers: n, riser, profile: climb(start, floor, -1) },
      { storey: id, cut: false, from: [X.half, middle] as Point, to: [start, floor + height] as Point, risers: n, riser, profile: climb(X.half, middle, 1) },
    ];
  });
}

export const STAIR_DEPTH = { cut: [0, 0.6], seen: [0.8, 2.0], wall: 2.4 } as const;

import type { Building, Pose } from './drawing'
import type { Solid } from './solids'

export const DISTRICTS = ['law', 'project', 'office'] as const
export type District = (typeof DISTRICTS)[number]

const SHEET = { wide: 0.9, deep: 1.26, thick: 0.05 }
const GAP = { x: 0.42, y: 0.42 }
const STACKS = { cols: 4, rows: 5 }
const DISTRICT_WIDE = STACKS.cols * (SHEET.wide + GAP.x) - GAP.x
export const DISTRICT_DEEP = STACKS.rows * (SHEET.deep + GAP.y) - GAP.y
const STREET = 1.5

export const sheetId = (district: District, col: number, row: number): string => `${district}-${col}-${row}`
const corner = (district: District, col: number, row: number): readonly [number, number] => [
  DISTRICTS.indexOf(district) * (DISTRICT_WIDE + STREET) + col * (SHEET.wide + GAP.x),
  row * (SHEET.deep + GAP.y),
]

const stackHeight = (col: number, row: number, seed: number): number =>
  0.12 + 1.5 * (0.5 + 0.5 * Math.sin(col * 2.3 + row * 1.7 + seed * 2.1) * Math.cos(row * 2.9 - col * 0.8 + seed)) ** 2

/** What is printed on a sheet: a drawing in the project, paragraphs everywhere else. */
function print(district: District, col: number, row: number): NonNullable<Solid['print']> {
  const top = SHEET.deep - 0.16
  if (district === 'project' && (col + row) % 2 === 0) {
    const [x0, y0, x1, y1] = [0.12, 0.34, SHEET.wide - 0.12, top]
    const middle = x0 + (x1 - x0) * (0.35 + 0.1 * (row % 3))
    return [
      [x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0],
      [middle, y0, middle, y1], [middle, (y0 + y1) / 2, x1, (y0 + y1) / 2], [x1 - 0.3, 0.16, x1, 0.16],
    ]
  }
  return Array.from({ length: 8 }, (_, i) => [0.12, top - i * 0.12, SHEET.wide - 0.12 - ((i * 7 + col * 3 + row) % 4) * 0.12, top - i * 0.12] as const)
}

const solids: Solid[] = DISTRICTS.flatMap((district, seed) =>
  Array.from({ length: STACKS.cols * STACKS.rows }, (_, i): Solid[] => {
    const [col, row] = [i % STACKS.cols, Math.floor(i / STACKS.cols)]
    const [x0, y0] = corner(district, col, row)
    const height = stackHeight(col, row, seed)
    const plan = { x0, y0, x1: x0 + SHEET.wide, y1: y0 + SHEET.deep }
    const courses = Array.from({ length: Math.floor(height / 0.075) }, (_, k) => (k + 1) * 0.075).filter((z) => z < height - 0.02)
    return [
      { material: 'paper', level: 0, ...plan, z0: 0, z1: height, courses },
      { material: 'paper', level: 0, ...plan, z0: height, z1: height + SHEET.thick, id: sheetId(district, col, row), print: print(district, col, row) },
    ]
  }).flat(),
)

export const archive: Building = { solids, floors: [0], tallLevel: 0, trees: [], lines: [] }

export function sheetAt(id: string): readonly [x: number, y: number, z: number] {
  const sheet = solids.find((solid) => solid.id === id)
  if (!sheet) throw new Error(`no sheet ${id}`)
  return [(sheet.x0 + sheet.x1) / 2, (sheet.y0 + sheet.y1) / 2, sheet.z1]
}

/** The middle of the near edge of a district, where its name stands. */
export const districtAt = (district: District): readonly [x: number, y: number, z: number] => [
  DISTRICTS.indexOf(district) * (DISTRICT_WIDE + STREET) + DISTRICT_WIDE / 2, -0.75, 0,
]

export const ARCHIVE_POSE: Pose = {
  yaw: -30, pitch: 38, x: (DISTRICTS.length * (DISTRICT_WIDE + STREET) - STREET) / 2, y: DISTRICT_DEEP / 2, z: 1.3, across: 21,
  cutZ: 99, cutY: -99, revision: 1, apart: 0, taller: 0, alone: 0, aloneLevel: 0,
}

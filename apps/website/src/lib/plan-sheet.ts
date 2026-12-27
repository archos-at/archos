export type Box = readonly [left: number, bottom: number, right: number, top: number]

interface Placed {
  id: string
  name: string
}

export interface Storey {
  name: string
  walls: (Placed & { box: Box })[]
  windows: (Placed & { hole: Box })[]
  doors: (Placed & { hole: Box; along: readonly number[]; to: readonly number[]; w: number })[]
  rooms: (Placed & { no: string; area: number; box: Box })[]
  stair: { id: string; box: Box; treads: number; tread: number }[]
  other: { id: string; kind: string; box: Box }[]
}

type Kind = 'wall' | 'opening' | 'line'

interface Mark {
  id: string
  kind: Kind
  d: string
}

export interface Label {
  id: string
  names: string[]
  x: number
  y: number
}

export interface Sheet {
  walls: string
  wallsApart: string
  openings: string
  lines: string
  linesApart: string
  labels: Label[]
}

export const DEPTH = 9
const STEPS_BELOW_CUT = 6
const SEAM = 0.012

const at = (value: number): number => Number(value.toFixed(3))
const up = (y: number): number => at(DEPTH - y)
const rectangle = ([left, bottom, right, top]: Box): string => `M${at(left)} ${up(bottom)}H${at(right)}V${up(top)}H${at(left)}Z`

const cutOut = ([left, bottom, right, top]: Box): string => rectangle([left - SEAM, bottom - SEAM, right + SEAM, top + SEAM])

const glazing = ([left, bottom, right, top]: Box): string =>
  [0, 0.42, 0.58, 1]
    .map((share) =>
      right - left > top - bottom
        ? `M${at(left)} ${up(bottom + (top - bottom) * share)}H${at(right)}`
        : `M${at(left + (right - left) * share)} ${up(bottom)}V${up(top)}`,
    )
    .join('')

function doorSwing({ hole: [left, bottom, right, top], along: [ax, ay], to: [tx, ty], w }: Storey['doors'][number]): string {
  const hingeX = ax > 0 || (ax === 0 && tx < 0) ? left : right
  const hingeY = ay > 0 || (ay === 0 && ty < 0) ? bottom : top
  const sweep = ax * ty - ay * tx > 0 ? 1 : 0
  return `M${at(hingeX)} ${up(hingeY)}L${at(hingeX + tx * w)} ${up(hingeY + ty * w)}A${at(w)} ${at(w)} 0 0 ${sweep} ${at(hingeX + ax * w)} ${up(hingeY + ay * w)}`
}

const treads = ([left, bottom, right]: Box, tread: number, count: number): string =>
  Array.from({ length: count + 1 }, (_, i) => `M${at(left)} ${up(bottom + i * tread)}H${at(right)}`).join('')

function flightFromBelow({ box, tread }: Storey['stair'][number]): string {
  const [left, bottom, right] = box
  const cut = bottom + STEPS_BELOW_CUT * tread
  const middle = (left + right) / 2
  return [
    treads(box, tread, STEPS_BELOW_CUT),
    `M${at(left - 0.12)} ${up(cut + 0.1)}L${at(middle - 0.08)} ${up(cut + 0.42)}L${at(middle + 0.02)} ${up(cut + 0.2)}L${at(right + 0.12)} ${up(cut + 0.52)}`,
    `M${at(left)} ${up(bottom)}V${up(cut + 0.16)}M${at(right)} ${up(bottom)}V${up(cut + 0.46)}`,
    `M${at(middle)} ${up(bottom - 0.25)}V${up(cut - 0.05)}M${at(middle - 0.1)} ${up(cut - 0.22)}L${at(middle)} ${up(cut - 0.05)}L${at(middle + 0.1)} ${up(cut - 0.22)}`,
  ].join('')
}

const duct = (box: Box): string => `${rectangle(box)}M${at(box[0])} ${up(box[1])}L${at(box[2])} ${up(box[3])}`

function marksOf(storey: Storey, entrance: boolean): Mark[] {
  const flights = entrance ? storey.stair.slice(0, 1) : storey.stair
  const fittings = storey.other.filter(({ kind }) => !(entrance && kind === 'IfcSlab'))
  return [
    ...storey.walls.map(({ id, box }): Mark => ({ id, kind: 'wall', d: rectangle(box) })),
    ...[...storey.windows, ...storey.doors].map(({ id, hole }): Mark => ({ id, kind: 'opening', d: cutOut(hole) })),
    ...storey.windows.map(({ id, hole }): Mark => ({ id, kind: 'line', d: glazing(hole) })),
    ...storey.doors.map((door): Mark => ({ id: door.id, kind: 'line', d: doorSwing(door) })),
    ...flights.map((flight): Mark => ({ id: flight.id, kind: 'line', d: entrance ? flightFromBelow(flight) : rectangle(flight.box) + treads(flight.box, flight.tread, flight.treads) })),
    ...fittings.map(({ id, kind, box }): Mark => ({ id, kind: 'line', d: kind === 'IfcDuctSegment' ? duct(box) : rectangle(box) })),
  ]
}

function labelsOf(houses: readonly Storey[]): Label[] {
  const [first] = houses
  return first.rooms
    .filter(({ name }) => name !== 'Stiege')
    .map(({ id, box: [left, bottom, right, top] }) => ({
      id,
      names: [...new Set(houses.flatMap(({ rooms }) => rooms.filter((room) => room.id === id).map(({ name }) => name)))],
      x: at((left + right) / 2),
      y: up((bottom + top) / 2),
    }))
}

export function sheet(houses: readonly Storey[], apart: ReadonlySet<string>, entrance: boolean): Sheet {
  const marks = houses.flatMap((house) => marksOf(house, entrance))
  const layer = (kind: Kind, differs?: boolean): string =>
    [...new Set(marks.filter((mark) => mark.kind === kind && (differs === undefined || apart.has(mark.id) === differs)).map(({ d }) => d))].join('')
  return {
    walls: layer('wall', false),
    wallsApart: layer('wall', true),
    openings: layer('opening'),
    lines: layer('line', false),
    linesApart: layer('line', true),
    labels: labelsOf(houses),
  }
}

import type { DetectedRoom, MeasureResponse, TapeMeasurement } from '@/lib/drawing-tape/wire'

const SHEET = { width: 1414, height: 1000, moved: 21 }
const at = (x: number, y: number): [number, number] => [(x + SHEET.moved) / SHEET.width, y / SHEET.height]
const square = (x0: number, y0: number, x1: number, y1: number) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)]

const reading = (value: number, points: TapeMeasurement['points'], fields: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.08,
  high: value + 0.08,
  provenance: 'vector_estimated',
  scaleState: 'estimated',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points,
  ...fields,
})

const room = (name: string, value: number, stamp: string, points: TapeMeasurement['points'], labelAt: [number, number]): DetectedRoom => ({
  points,
  labelAt,
  label: name,
  name,
  stamp: [name],
  printedArea: stamp,
  stampsInside: 1,
  measurement: reading(value, points, { printedCheck: { text: stamp, agrees: Math.abs(value - Number.parseFloat(stamp.replace(',', '.'))) < 0.2 } }),
})

export const MEASURED_ROOMS: MeasureResponse = {
  rooms: {
    rooms: [
      room('Wohnen', 38.42, '38,4 m²', square(142, 152, 560, 770), at(360, 448)),
      room('Küche', 9.58, '9,6 m²', square(574, 152, 800, 450), at(636, 308)),
      room('Bad', 7.31, '8,1 m²', square(814, 152, 998, 450), at(882, 428)),
      room('Schlafen', 19.77, '19,8 m²', square(574, 464, 998, 770), at(672, 618)),
    ],
    scales: [{ ratio: 100, basis: 'scale_note' }],
    capped: false,
    read: true,
    versionId: '0b6f2c1e-7a35-4f0e-8a52-6d9c3e1f4b70',
  },
}

export const MEASURED_WIDTH: MeasureResponse = {
  measurement: reading(1.29, [at(690, 457), at(770, 457)], { quantity: 'distance', unit: 'm', low: 1.28, high: 1.3, provenance: 'vector_verified', scaleState: 'verified' }),
}

/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import {
  addMeasurement,
  completeMeasurement,
  distanceMetres,
  formatMetres,
  horizontalMetres,
  isSkew,
  verticalMetres,
  enclosedSquareMetres,
  formatSquareMetres,
  isArea,
  stepChain,
  takeBackMeasurement,
  measuredTotals,
  type MeasureAnchor,
} from './viewer-measure'

const at = (x: number, y: number, z: number): MeasureAnchor => ({
  point: { x, y, z },
  snap: 'vertex',
})

describe('the numbers a measurement reports', () => {
  it('measures the straight line between the picks', () => {
    expect(distanceMetres({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5)
  })

  it('measures the horizontal run on the ground plane, not on X/Y', () => {
    const from = { x: 0, y: 0, z: 0 }
    const to = { x: 3, y: 10, z: 4 }
    expect(horizontalMetres(from, to)).toBe(5)
  })

  it('reports the rise with the sign the picks were taken in', () => {
    expect(verticalMetres({ x: 0, y: 3, z: 0 }, { x: 0, y: 2.6, z: 0 })).toBeCloseTo(-0.4, 10)
  })
})

describe('when the components are worth printing', () => {
  it('speaks up on a diagonal, where one number answers nothing', () => {
    expect(isSkew({ x: 0, y: 0, z: 0 }, { x: 3, y: 1.5, z: 0 })).toBe(true)
  })
})

describe('how a length is written', () => {
  it('keeps the trailing zero a dimension needs', () => {
    expect(formatMetres(2.4, 'en-GB')).toBe('2.40 m')
    expect(formatMetres(2.4, 'de-AT')).toBe('2,40 m')
    expect(formatMetres(1, 'en-GB')).toBe('1.00 m')
  })

  it('rounds to the centimetre', () => {
    expect(formatMetres(1.20449, 'en-GB')).toBe('1.20 m')
    expect(formatMetres(1.206, 'en-GB')).toBe('1.21 m')
  })

  it('switches to millimetres rather than printing 0.00 m', () => {
    expect(formatMetres(0.004, 'en-GB')).toBe('4 mm')
    expect(formatMetres(-0.004, 'en-GB')).toBe('-4 mm')
  })
})

describe('closing a measurement', () => {
  it('refuses a pick that did not move', () => {
    expect(completeMeasurement(at(1, 2, 3), at(1, 2, 3))).toBeNull()
    expect(completeMeasurement(at(1, 2, 3), at(1, 2.0005, 3))).toBeNull()
  })

  it('accepts a millimetre of travel', () => {
    expect(completeMeasurement(at(0, 0, 0), at(0, 0.0011, 0))).not.toBeNull()
  })
})

describe('the list of measurements', () => {

  it('does not stack a re-measurement on top of itself', () => {
    const one = completeMeasurement(at(0, 0, 0), at(2, 0, 0))
    const again = completeMeasurement(at(0, 0, 0), at(2, 0, 0))
    expect(one).not.toBeNull()
    const list = addMeasurement(addMeasurement([], one!), again!)
    expect(list).toHaveLength(1)
  })

  it('keeps distinct measurements', () => {
    const one = completeMeasurement(at(0, 0, 0), at(2, 0, 0))!
    const other = completeMeasurement(at(0, 0, 0), at(0, 3, 0))!
    expect(addMeasurement([one], other)).toHaveLength(2)
  })
})

describe('areas', () => {
  const room = [at(0, 0, 0), at(4, 0, 0), at(4, 0, 3), at(0, 0, 3)]

  it('measures a floor and a wall by Newell, whichever way they were walked round', () => {
    expect(enclosedSquareMetres(room.map((c) => c.point), false)).toBeCloseTo(12)
    expect(enclosedSquareMetres([...room].reverse().map((c) => c.point), false)).toBeCloseTo(12)
    expect(enclosedSquareMetres([at(0, 0, 0), at(5, 0, 0), at(5, 2.5, 0), at(0, 2.5, 0)].map((c) => c.point), false)).toBeCloseTo(12.5)
  })

  it('gives the Grundriss the footprint even when the corners snapped at different heights', () => {
    const uneven = [at(0, 0, 0), at(4, 1, 0), at(4, 1, 3), at(0, 0, 3)].map((c) => c.point)
    expect(enclosedSquareMetres(uneven, true)).toBeCloseTo(12)
    expect(enclosedSquareMetres(uneven, false)).toBeGreaterThan(12)
  })

  it('prints square metres to the centimetre', () => {
    expect(formatSquareMetres(51.987, 'de')).toBe('51,99 m²')
  })

  it('chains each click into a line, ends on a click on the last point, and closes an area on the first', () => {
    const never = () => false
    let step = stepChain(null, room[0]!, never, true)
    expect(step).toEqual({ chain: [room[0]], done: [] })
    step = stepChain(step.chain, room[1]!, never, true)
    expect(step.done).toHaveLength(1)
    expect(stepChain(step.chain, room[1]!, never, true)).toEqual({ chain: null, done: [] })
    step = stepChain(step.chain, room[2]!, never, true)
    step = stepChain(step.chain, room[3]!, never, true)
    const closed = stepChain(step.chain, at(0.01, 0, 0), () => true, true)
    expect(closed.chain).toBeNull()
    expect(closed.done.map((measured) => (isArea(measured) ? measured.squareMetres : 'line'))).toEqual(['line', 12])
  })

  it('never closes two points into an area', () => {
    const step = stepChain([room[0]!, room[1]!], at(0, 0, 0.001), () => true, true)
    expect(step.chain).toHaveLength(3)
    expect(step.done.some(isArea)).toBe(false)
  })
})

describe('measuredTotals', () => {
  const line = (length: number) => ({ id: `l${length}`, from: at(0, 0, 0), to: at(length, 0, 0) })
  const area = (squareMetres: number) => ({ id: `a${squareMetres}`, corners: [], squareMetres })

  it('adds lengths and areas each once there are two of a kind', () => {
    expect(measuredTotals([line(2), line(3.5), area(12), area(13.31)], 'de-AT')).toEqual(['5,50 m', '25,31 m²'])
  })

  it('leaves out the sides of a measured area', () => {
    const corners = [at(0, 0, 0), at(4, 0, 0), at(4, 0, 3)]
    const sides = [{ id: 's1', from: corners[0]!, to: corners[1]! }, { id: 's2', from: corners[2]!, to: corners[1]! }]
    expect(measuredTotals([...sides, { id: 'a', corners, squareMetres: 6 }, line(2), line(1)], 'de-AT')).toEqual(['3,00 m'])
  })

  it('leaves a single measurement to its own label', () => {
    expect(measuredTotals([line(2), area(12)], 'de-AT')).toEqual([])
  })
})

describe('takeBackMeasurement', () => {
  const line = (length: number) => ({ id: `l${length}`, from: at(0, 0, 0), to: at(length, 0, 0) })

  it('takes the last one, or the one named', () => {
    const measured = [line(1), line(2), line(3)]
    expect(takeBackMeasurement(measured, null)).toEqual([line(1), line(2)])
    expect(takeBackMeasurement(measured, 'l1')).toEqual([line(2), line(3)])
    expect(takeBackMeasurement(measured, 'gone')).toBe(measured)
    expect(takeBackMeasurement([], null)).toEqual([])
  })

  it('takes an area with the sides drawn for it', () => {
    const corners = [at(0, 0, 0), at(4, 0, 0), at(4, 0, 3)]
    const sides = corners.map((from, index) => ({ id: `s${index}`, from, to: corners[(index + 1) % 3]! }))
    expect(takeBackMeasurement([line(2), ...sides, { id: 'a', corners, squareMetres: 6 }], null)).toEqual([line(2)])
  })
})

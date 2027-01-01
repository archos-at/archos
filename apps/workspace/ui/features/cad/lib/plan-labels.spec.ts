import { expect, it } from 'vitest'
import { placeLabels } from './plan-labels'
import { frameOf, type PlanShape } from './plan-shapes'

const door: PlanShape = { guid: 'DOOR', type: 'Door', role: 'changed', closed: true, points: [[4, 4], [4.9, 4], [4.9, 4.1], [4, 4.1]] }
const wall: PlanShape = { guid: null, type: 'Wall', role: 'context', closed: true, points: [[0, 0], [10, 0], [10, 8], [0, 8]] }
const RADIUS = 8

it('keeps a number off the ring that marks its element', () => {
  const frame = frameOf([wall, door])
  if (!frame) throw new Error('no frame')
  const words = new Map([['DOOR', ['T2.01']]])
  const apart = (ringed: boolean): number => {
    const { labels } = placeLabels([wall, door], words, frame, 1, () => ringed)
    return Math.abs(labels[0].at[1] - frame.at([4.45, 4.05])[1])
  }
  expect(apart(true)).toBeGreaterThan(RADIUS + 6)
  expect(apart(true)).toBeGreaterThan(apart(false))
})

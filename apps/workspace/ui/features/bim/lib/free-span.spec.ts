// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { fitInFreeSpan, freeSpanOf, presetScreenRight, screenRightOf, snugForDrawing } from './free-span'

const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 3, z: 6 } }
const stage = { left: 100, width: 1000 }

describe('freeSpanOf', () => {
  it('is the width between the rails and panels, less a gap', () => {
    const span = freeSpanOf(stage, [
      { side: 'left', left: 112, right: 292 },
      { side: 'right', left: 708, right: 1088 },
    ])
    expect(span.from).toBeCloseTo(0.2)
    expect(span.to).toBeCloseTo(0.6)
  })

  it('is the whole stage when too little is left over', () => {
    expect(freeSpanOf(stage, [{ side: 'right', left: 300, right: 1088 }])).toEqual({
      from: 0,
      to: 1,
    })
  })
})

describe('fitInFreeSpan', () => {
  const span = { from: 0.2, to: 0.6 }
  const padding = 1.5
  const onScreen = (fitted: typeof box, worldX: number) =>
    0.5 + ((worldX - fitted.min.x) / (fitted.max.x - fitted.min.x) - 0.5) / padding

  it('leaves the box alone when nothing covers the stage', () => {
    expect(fitInFreeSpan(box, { from: 0, to: 1 }, presetScreenRight('top'))).toEqual({
      box,
      lensShiftX: 0,
      aspectShare: 1,
    })
  })

  it('widens a plan view so the model lands centred in the free span, padded like a fit', () => {
    const { box: fitted, lensShiftX } = fitInFreeSpan(box, span, presetScreenRight('top'))
    expect(lensShiftX).toBe(0)
    expect(fitted.min.z).toBe(0)
    expect((onScreen(fitted, 0) + onScreen(fitted, 10)) / 2).toBeCloseTo(0.4)
    expect(onScreen(fitted, 10) - onScreen(fitted, 0)).toBeCloseTo(0.4 / padding)
  })

  it('widens the other way when screen right is world -x', () => {
    const { box: fitted } = fitInFreeSpan(box, span, presetScreenRight('back'))
    const mirrored = 1 - (onScreen(fitted, 0) + onScreen(fitted, 10)) / 2
    expect(mirrored).toBeCloseTo(0.4)
  })

  it('fits the perspective view to the aspect of the span and shifts the lens to its centre', () => {
    const { box: fitted, lensShiftX, aspectShare } = fitInFreeSpan(box, span, null)
    expect(fitted).toEqual(box)
    expect(aspectShare).toBeCloseTo(0.4)
    expect(lensShiftX).toBeCloseTo(-0.2)
  })
})

describe('screenRightOf', () => {
  it('reads the top view with north up as world +x, and a view from the east as world -z', () => {
    expect(
      screenRightOf({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 })
    ).toEqual({ axis: 'x', sign: 1 })
    expect(
      screenRightOf({ x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
    ).toEqual({ axis: 'z', sign: -1 })
  })

  it('agrees with every preset the plan and the elevations use', () => {
    expect(
      screenRightOf({ x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
    ).toEqual(presetScreenRight('front'))
    expect(
      screenRightOf({ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
    ).toEqual(presetScreenRight('back'))
    expect(
      screenRightOf({ x: -10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
    ).toEqual(presetScreenRight('left'))
  })
})

describe('snugForDrawing', () => {
  it('shrinks the box about its centre so the renderer pads it 1.2, not 1.5', () => {
    const snug = snugForDrawing({ min: { x: 0, y: 0, z: -10 }, max: { x: 20, y: 5, z: 10 } })
    expect(snug.min.x).toBeCloseTo(2)
    expect(snug.max.x).toBeCloseTo(18)
    expect(snug.min.z).toBeCloseTo(-8)
    expect((snug.min.y + snug.max.y) / 2).toBeCloseTo(2.5)
  })
})

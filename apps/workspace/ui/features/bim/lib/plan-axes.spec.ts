import { describe, expect, it } from 'vitest'

import { axesInRenderFrame, axisSegments, hasGrid, hiddenBehind, visibleSegment } from './plan-axes'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('hasGrid', () => {
  it('finds an IfcGrid in the STEP text and nothing in a file without one', () => {
    expect(hasGrid(bytes("#1=IFCWALL('a');\n#9=IFCGRID('g',$,$,$,$,$,(#10),(#11),$);"))).toBe(true)
    expect(hasGrid(bytes("#1=IFCGRIDAXIS('A',#2,.T.);#3=IFCWALL('IFCGRI');"))).toBe(false)
  })
})

describe('axesInRenderFrame', () => {
  it('moves world axes by the offset that moved the model', () => {
    expect(axesInRenderFrame([{ tag: 'A', start: [100, 0, -5], end: [100, 0, 5] }], { x: 100, y: 0, z: 0 })).toEqual([
      { tag: 'A', start: { x: 0, y: 0, z: -5 }, end: { x: 0, y: 0, z: 5 } },
    ])
  })
})

describe('visibleSegment', () => {
  const rect = { left: 10, top: 10, right: 90, bottom: 90 }

  it('keeps a segment inside the viewport as it is', () => {
    expect(visibleSegment({ x: 20, y: 20 }, { x: 80, y: 20 }, rect)).toEqual([
      { x: 20, y: 20 },
      { x: 80, y: 20 },
    ])
  })

  it('cuts a segment running off the screen at the inset edge', () => {
    expect(visibleSegment({ x: 50, y: -200 }, { x: 50, y: 300 }, rect)).toEqual([
      { x: 50, y: 10 },
      { x: 50, y: 90 },
    ])
  })

  it('drops a segment wholly outside', () => {
    expect(visibleSegment({ x: -50, y: 0 }, { x: -50, y: 100 }, rect)).toBeNull()
  })
})

describe('hiddenBehind', () => {
  const eye = { x: 0, y: 10, z: 10 }
  const end = { x: 0, y: 0, z: -10 }

  it('hides an axis end the model stands in front of and keeps one it does not', () => {
    expect(hiddenBehind(eye, end, { x: 0, y: 5, z: 0 })).toBe(true)
    expect(hiddenBehind(eye, end, { x: 0, y: 0.05, z: -9.9 })).toBe(false)
    expect(hiddenBehind(eye, end, null)).toBe(false)
  })
})

describe('axisSegments', () => {
  it('lists each axis as one line segment for the renderer', () => {
    expect(Array.from(axisSegments([{ tag: '1', start: { x: 0, y: 0, z: 1 }, end: { x: 2, y: 0, z: 1 } }]))).toEqual([0, 0, 1, 2, 0, 1])
  })
})

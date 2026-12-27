// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { arrowDegrees, northInRenderFrame, trueNorthOf } from './true-north'

const step = (lines: string[]) => new TextEncoder().encode(['ISO-10303-21;', 'DATA;', ...lines, 'ENDSEC;'].join('\n'))

describe('trueNorthOf', () => {
  it('reads the model context’s TrueNorth direction', () => {
    const file = step([
      '#92=IFCAXIS2PLACEMENT3D(#6,$,$);',
      '#93=IFCDIRECTION((0.5,0.8660254));',
      "#95=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.01,#92,#93);",
      "#96=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#95,$,.MODEL_VIEW.,$);",
    ])
    const north = trueNorthOf(file)
    expect(north?.eastward).toBeCloseTo(0.5)
    expect(north?.northward).toBeCloseTo(0.866)
  })

  it('is null when no context names a TrueNorth', () => {
    expect(trueNorthOf(step(["#95=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.01,#92,$);"]))).toBeNull()
    expect(trueNorthOf(step([]))).toBeNull()
  })
})

describe('north arrow', () => {
  it('puts project north at render -Z when the file names none', () => {
    expect(northInRenderFrame(null)).toEqual({ x: 0, y: 0, z: -1 })
  })

  it('turns clockwise from screen up as north swings east', () => {
    expect(arrowDegrees({ x: 0, y: -1, z: 0 })).toBeCloseTo(0)
    expect(arrowDegrees({ x: 1, y: 0, z: 0 })).toBeCloseTo(90)
    expect(arrowDegrees({ x: 0, y: 0, z: 1 })).toBeNull()
  })
})

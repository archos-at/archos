import { describe, expect, it } from 'vitest'
import { planFilename, planToWorld } from './plan-export'

describe('planToWorld', () => {
  it('keeps north up: the exporter hands over plan y already flipped to IFC north', () => {
    const toWorld = planToWorld(null, 1)
    expect(toWorld({ x: 2, y: 3 })).toEqual({ x: 2, y: 3 })
    expect(toWorld({ x: -4.5, y: -1.25 })).toEqual({ x: -4.5, y: -1.25 })
  })
})

describe('planFilename', () => {
  it('names the drawing after the model', () => {
    expect(planFilename('Haus A.ifc', 'dxf')).toBe('Haus A-grundriss.dxf')
    expect(planFilename('Haus.IFCZIP', 'pdf')).toBe('Haus-grundriss.pdf')
  })

  it('falls back to a plain name without a file', () => {
    expect(planFilename(null, 'dxf')).toBe('modell-grundriss.dxf')
  })
})

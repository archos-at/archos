// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { planFilename, planRoomLabels, planToWorld, sectionToWorld } from './plan-export'

describe('planToWorld', () => {
  it('keeps north up: the exporter hands over plan y already flipped to IFC north', () => {
    const toWorld = planToWorld(null, 1)
    expect(toWorld({ x: 2, y: 3 })).toEqual({ x: 2, y: 3 })
    expect(toWorld({ x: -4.5, y: -1.25 })).toEqual({ x: -4.5, y: -1.25 })
  })
})

describe('sectionToWorld', () => {
  it('writes the model height up and runs along the cut to the right, from whichever side it is seen', () => {
    for (const section of [
      { axis: 'z', atMetres: 2, flipped: false },
      { axis: 'z', atMetres: 2, flipped: true },
      { axis: 'x', atMetres: 2, flipped: false },
      { axis: 'x', atMetres: 2, flipped: true },
    ] as const) {
      const toWorld = sectionToWorld(null, section)
      const left = toWorld({ x: 1, y: 2.5 })
      const right = toWorld({ x: 4, y: 2.5 })
      expect(left.y).toBeCloseTo(2.5)
      expect(right.x - left.x).toBeCloseTo(3)
    }
  })
})

describe('planFilename', () => {
  it('names the drawing after the model', () => {
    expect(planFilename('Haus A.ifc', 'dxf')).toBe('Haus A-grundriss.dxf')
    expect(planFilename('Haus.IFCZIP', 'pdf')).toBe('Haus-grundriss.pdf')
  })

  it('names a section as one', () => {
    expect(planFilename('Haus.ifc', 'pdf', 'section')).toBe('Haus-schnitt.pdf')
  })

  it('falls back to a plain name without a file', () => {
    expect(planFilename(null, 'dxf')).toBe('modell-grundriss.dxf')
  })
})

describe('planRoomLabels', () => {
  const rooms = [
    { globalId: 'a', name: 'Küche', area: '12,00 m²' },
    { globalId: 'b', name: 'Bad', area: null },
    { globalId: 'c', name: 'Dachboden', area: '30,00 m²' },
    { globalId: 'gone', name: 'Not in the model', area: null },
  ]
  const elements = [
    { globalId: 'a', expressId: 1, ifcType: 'IfcSpace', name: 'Küche', storeyName: 'EG' },
    { globalId: 'b', expressId: 2, ifcType: 'IfcSpace', name: 'Bad', storeyName: 'EG' },
    { globalId: 'c', expressId: 3, ifcType: 'IfcSpace', name: 'Dachboden', storeyName: 'DG' },
  ]
  const boxes = new Map([
    [1, { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2.5, z: 3 } }],
    [2, { min: { x: 4, y: 0, z: 0 }, max: { x: 6, y: 2.5, z: 3 } }],
    [3, { min: { x: 0, y: 3, z: 0 }, max: { x: 6, y: 5.5, z: 3 } }],
  ])

  it('names each room the cut passes through, in the middle of its footprint, with the room for its label', () => {
    expect(planRoomLabels(rooms, elements, (id) => boxes.get(id), 1, null)).toEqual([
      { name: 'Küche', area: '12,00 m²', at: { x: 2, y: 1.5 }, span: { min: { x: 0, y: 0 }, max: { x: 4, y: 3 } } },
      { name: 'Bad', area: null, at: { x: 5, y: 1.5 }, span: { min: { x: 4, y: 0 }, max: { x: 6, y: 3 } } },
    ])
  })

  it('leaves out a room the reader hid', () => {
    expect(planRoomLabels(rooms, elements, (id) => boxes.get(id), 1, new Set([2])).map((label) => label.name)).toEqual(['Küche'])
  })
})

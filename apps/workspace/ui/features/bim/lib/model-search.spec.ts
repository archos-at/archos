// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BimViewerElement } from './model-index'
import { searchElements } from './model-search'

const element = (expressId: number, ifcType: string, name: string | null, storeyName = 'Erdgeschoß', tag: string | null = null): BimViewerElement => ({
  globalId: `gid-${expressId}`,
  expressId,
  ifcType,
  name,
  storeyName,
  tag,
})

const LABELS: Record<string, string> = { IfcDoor: 'Türen', IfcWall: 'Wände', IfcSpace: 'Räume' }
const classLabel = (ifcType: string): string => LABELS[ifcType] ?? ifcType

const MODEL = [
  element(1, 'IfcDoor', 'Doors_IntSgl:810x2110mm:285959'),
  element(2, 'IfcDoor', 'Doors_ExtDbl_Flush:1810x2110mm:285860'),
  element(3, 'IfcWall', 'Basic Wall:Wall-Ext_102Bwk:285330', 'Obergeschoß'),
  element(4, 'IfcSpace', '1 - Living room', 'Erdgeschoß', 'R-01'),
  element(5, 'IfcSpace', 'Wohnküche'),
]

describe('searching the model', () => {
  it('finds every door by its class, as the architect calls it', () => {
    expect(searchElements(MODEL, 'tür', classLabel).all).toEqual([2, 1])
  })

  it('needs every word, across name and storey', () => {
    expect(searchElements(MODEL, 'wall ober', classLabel).all).toEqual([3])
    expect(searchElements(MODEL, 'wall erd', classLabel).all).toEqual([])
  })

  it('ignores case and finds a word inside a compound, so KÜCHE finds the Wohnküche', () => {
    expect(searchElements(MODEL, 'KÜCHE', classLabel).all).toEqual([5])
  })

  it('keeps the umlaut, so tür finds the doors and never Furniture', () => {
    const withFurniture = [...MODEL, element(9, 'IfcFurniture', 'Furniture_Piano:1370x600x1170mm:293961')]
    expect(searchElements(withFurniture, 'tür', classLabel).all).toEqual([2, 1])
  })

  it('finds an element by its tag or its GlobalId', () => {
    expect(searchElements(MODEL, 'r-01', classLabel).all).toEqual([4])
    expect(searchElements(MODEL, 'gid-3', classLabel).all).toEqual([3])
  })

  it('puts the names that start with what was typed first', () => {
    const rooms = [element(6, 'IfcSpace', 'Abstellraum'), element(7, 'IfcSpace', 'Raum 2'), element(8, 'IfcSpace', 'Raum 10')]
    expect(searchElements(rooms, 'raum', classLabel).hits.map((hit) => hit.name)).toEqual(['Raum 2', 'Raum 10', 'Abstellraum'])
  })

  it('shows at most the limit, and still counts every match', () => {
    const many = Array.from({ length: 80 }, (_, index) => element(100 + index, 'IfcWall', `Wand ${index}`))
    const result = searchElements(many, 'wand', classLabel, 50)
    expect(result.hits).toHaveLength(50)
    expect(result.all).toHaveLength(80)
  })

  it('finds nothing for nothing typed', () => {
    expect(searchElements(MODEL, '   ', classLabel)).toEqual({ hits: [], all: [] })
  })
})

// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readElementBounds } from '@/lib/bim/element-bounds'
import { extractIfcModel } from '@/lib/bim/extract'
import { stateIfc } from './state-ifc'
import { GLASS, PAINT, ROOM, WALL, WINDOW, box, frame, piece } from './state.fixtures'
import type { CadPiece, CadStateFrame } from './piece'

const AT = new Date('2026-12-22T16:05:00Z')
const built = (pieces: CadPiece[], given: Partial<CadStateFrame> = {}) =>
  stateIfc({ key: 'model-1', frame: frame(given), pieces, at: AT }, { name: 'haus.ifc', by: 'test' })
const buffer = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
const read = (pieces: CadPiece[], given?: Partial<CadStateFrame>) => extractIfcModel(buffer(built(pieces, given)), 'haus.ifc')

const wall = piece(WALL, {
  attributes: { Name: "Außenwand d'Or", Tag: WALL },
  properties: [
    { set: 'Pset_WallCommon', name: 'IsExternal', valueType: 'IfcBoolean', value: 'True', enumerated: false },
    { set: 'Pset_WallCommon', name: 'Status', valueType: 'IfcLabel', value: 'NEW', enumerated: true },
    { set: 'Brandschutz', name: 'Feuerwiderstand', valueType: 'IfcLabel', value: 'REI 90', enumerated: false },
    { set: 'Bauphysik', name: 'U-Wert', valueType: 'IfcReal', value: '0.18', enumerated: false },
  ],
  quantities: { volume: 4.5, length: 5, grossVolume: 9, referenceSideSurface: 15 },
  materials: ['Stahlbeton', 'Dämmung'],
})
const window = piece(WINDOW, {
  type: 'Window',
  elementId: 'F_01',
  ifcType: 'IfcWindow',
  host: WALL,
  surfaces: [GLASS, PAINT],
  bodies: [box([1, 0, 1], [2, 0.1, 2], (face) => (face < 2 ? 1 : 0))],
  quantities: { width: 1, height: 1 },
})
const room = piece(ROOM, { type: 'Zone', elementId: '01', ifcType: 'IfcSpace', story: 1, quantities: { netArea: 20, area: 18 } })

describe('the IFC of a state', () => {
  it('is read by the project like an uploaded one: storeys, names, properties, materials', async () => {
    const model = await read([wall, window, room])
    const element = model.elements.find((one) => one.ifcType === 'IfcWall')
    expect(model.storeys.map((one) => [one.name, one.elevation])).toEqual([['Erdgeschoss', 0], ['1. Obergeschoss', 3.2]])
    expect(element).toMatchObject({ name: "Außenwand d'Or", tag: WALL, storeyName: 'Erdgeschoss', materials: ['Stahlbeton', 'Dämmung'] })
    expect(element?.properties).toMatchObject({
      Pset_WallCommon: { IsExternal: true, Status: 'NEW' },
      'Brandschutz': { Feuerwiderstand: 'REI 90' },
      Bauphysik: { 'U-Wert': 0.18 },
    })
    expect(model.elements.find((one) => one.ifcType === 'IfcSpace')?.storeyName).toBe('1. Obergeschoss')
    expect(model.health?.issues.filter((one) => one.severity === 'error')).toEqual([])
  })

  it('states no measurement that an export would compute differently', async () => {
    const model = await read([wall, window, room])
    const quantities = Object.fromEntries(model.elements.map((one) => [one.ifcType, Object.values(one.quantities).flatMap(Object.keys)]))
    expect(quantities).toMatchObject({ IfcWall: ['NetVolume', 'Length'], IfcWindow: [], IfcSpace: ['NetFloorArea'] })
  })

  it('puts every body where the CAD program has it, whatever the height of its storey', async () => {
    const pieces = [wall, room]
    const model = await read(pieces)
    const bounds = await readElementBounds(new Uint8Array(built(pieces)))
    for (const { expressId } of model.elements.filter((one) => ['IfcWall', 'IfcSpace'].includes(one.ifcType))) {
      expect(bounds.get(expressId)?.map((value) => Math.round(value * 1000) / 1000)).toEqual([0, 0, 0, 5, 0.3, 3])
    }
  })

  it('has the same bytes each time it is built, and the same ids after a change elsewhere', async () => {
    expect(built([wall, room])).toEqual(built([wall, room]))
    const [before, after] = await Promise.all([read([wall, room]), read([wall])])
    const idOf = (model: typeof before) => model.elements.find((one) => one.ifcType === 'IfcWall')?.globalId
    expect(idOf(after)).toBe(idOf(before))
  })

  it('leaves out what is on a hidden layer, and the opening of a hidden wall', async () => {
    const opening = piece(WINDOW, { type: 'Opening', ifcType: null, host: WALL })
    const model = await read([wall, opening, room], { hidden: [WALL] })
    expect(model.elements.map((one) => one.ifcType)).toEqual(['IfcSpace'])
  })

  it('leaves out an opening whose wall is not in the state, and keeps an element of an unknown class', async () => {
    const opening = piece(WINDOW, { type: 'Opening', ifcType: null, host: null })
    const odd = piece(ROOM, { type: 'Lamp', ifcType: 'IfcSomethingNew' })
    const model = await read([wall, opening, odd])
    expect(model.elements.map((one) => one.ifcType).sort()).toEqual(['IfcBuildingElementProxy', 'IfcWall'])
  })
})

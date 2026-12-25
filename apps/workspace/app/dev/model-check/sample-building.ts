import type { BimElement } from '@/lib/bim/types'

type Triple = readonly [number, number, number]
type Properties = Record<string, string | number | boolean>

interface Part {
  type: string
  name: string
  storey: 0 | 1
  /** The lower corner nearest the origin and the size, in millimetres, above the storey's floor. */
  at: Triple
  size: Triple
  set?: string
  properties?: Properties
  quantities?: Record<string, number>
}

interface Opening {
  part: Part
  wall: Part
}

const DEPTH = 9000
const LENGTH = 15000
const WALL = 300
const PARTITION = 100
const CLEAR = 2800
const STOREY = 3100

export const STOREYS = [
  { name: 'Erdgeschoß', elevation: 0 },
  { name: 'Obergeschoß', elevation: STOREY / 1000 },
] as const

const parts: Part[] = []
const openings: Opening[] = []

const add = (part: Part): Part => {
  parts.push(part)
  return part
}

const wall = (storey: 0 | 1, name: string, at: Triple, size: Triple, external: boolean, properties: Properties = {}): Part =>
  add({ type: 'IfcWall', name, storey, at, size, set: 'Pset_WallCommon', properties: { IsExternal: external, LoadBearing: external, ...properties } })

const cut = (host: Part, part: Part): void => {
  openings.push({ part: add(part), wall: host })
}

function storey(level: 0 | 1): void {
  const rated: Properties = level === 0 ? { FireRating: 'REI 60' } : {}
  const outer: Properties = { ThermalTransmittance: 0.18, ...rated }
  const south = wall(level, 'AW 30 Süd', [0, 0, 0], [LENGTH, WALL, CLEAR + 100], true, outer)
  const north = wall(level, 'AW 30 Nord', [0, DEPTH - WALL, 0], [LENGTH, WALL, CLEAR + 100], true, level === 1 ? { ThermalTransmittance: 0.42 } : outer)
  wall(level, 'AW 30 West', [0, WALL, 0], [WALL, DEPTH - 2 * WALL, CLEAR + 100], true, outer)
  wall(level, 'AW 30 Ost', [LENGTH - WALL, WALL, 0], [WALL, DEPTH - 2 * WALL, CLEAR + 100], true, outer)
  const inner = { AcousticRating: 'Rw 53 dB' }
  const hallSouth = wall(level, 'IW 10 Gang Süd', [WALL, 3600, 0], [LENGTH - 2 * WALL, PARTITION, CLEAR], false, inner)
  const hallNorth = wall(level, 'IW 10 Gang Nord', [WALL, 5200, 0], [LENGTH - 2 * WALL, PARTITION, CLEAR], false, inner)
  for (const x of [5000, 10000]) wall(level, 'IW 10 Büro', [x, WALL, 0], [PARTITION, 3300, CLEAR], false, inner)
  for (const x of [4000, 6200, 10500]) wall(level, 'IW 10 Nebenraum', [x, 5300, 0], [PARTITION, 3400, CLEAR], false, inner)
  add({ type: 'IfcSlab', name: 'Decke 30', storey: level, at: [0, 0, -200], size: [LENGTH, DEPTH, 200], set: 'Pset_SlabCommon', properties: { IsExternal: false, AcousticRating: 'Rw 58 dB' } })

  const door = (host: Part, number: string, room: string, x: number, clear: number): void =>
    cut(host, {
      type: 'IfcDoor',
      name: `T-${level}${number} ${room}`,
      storey: level,
      at: [x, host.at[1], 0],
      size: [clear + 100, host.size[1], 2100],
      quantities: { ClearWidth: clear },
    })
  const window = (host: Part, x: number, width: number): void =>
    cut(host, {
      type: 'IfcWindow',
      name: `F ${width / 1000} m`,
      storey: level,
      at: [x, host.at[1] + 100, 900],
      size: [width, 100, 1500],
      set: 'Pset_WindowCommon',
      properties: { ThermalTransmittance: 0.9 },
    })
  door(hallSouth, '1', 'Büro West', 3600, 900)
  door(hallSouth, '2', 'Büro Mitte', 8600, 900)
  door(hallSouth, '3', 'Besprechung', 13200, 900)
  door(hallNorth, '4', 'Teeküche', 2800, 900)
  door(hallNorth, '5', 'Abstellraum', 4700, level === 0 ? 700 : 800)
  door(hallNorth, '6', 'Technik', 7600, level === 0 ? 800 : 750)
  if (level === 0) door(south, '0', 'Eingang', 6800, 1000)
  for (const x of level === 0 ? [1200, 11800] : [1200, 6400, 11800]) window(south, x, 2200)
  for (const x of [1200, 7400, 11800]) window(north, x, 1800)

  const room = (name: string, at: Triple, size: Triple): Part =>
    add({ type: 'IfcSpace', name, storey: level, at, size, quantities: { FinishCeilingHeight: size[2] } })
  room('Büro West', [WALL, WALL, 0], [4700, 3300, CLEAR])
  room('Büro Mitte', [5100, WALL, 0], [4900, 3300, CLEAR])
  room('Besprechung', [10100, WALL, 0], [4600, 3300, level === 1 ? 2420 : CLEAR])
  room('Gang', [WALL, 3700, 0], [LENGTH - 2 * WALL, 1500, CLEAR])
}

storey(0)
storey(1)
add({ type: 'IfcColumn', name: 'STB-Stütze', storey: 0, at: [6000, 4350, 0], size: [250, 250, CLEAR + 100], set: 'Pset_ColumnCommon', properties: { LoadBearing: true } })
add({ type: 'IfcSlab', name: 'Dachdecke', storey: 1, at: [0, 0, CLEAR + 100], size: [LENGTH, DEPTH, 200], set: 'Pset_SlabCommon', properties: { IsExternal: true } })

const GLOBAL_ID_LENGTH = 22
const globalId = (index: number): string => `1Check${String(index).padStart(GLOBAL_ID_LENGTH - 6, '0')}`
const FIRST_LINE = 1000

const real = (value: number): string => (Number.isInteger(value) ? `${value}.` : String(value))
const quoted = (text: string): string =>
  `'${text.replace(/[^\x20-\x7e]/g, (letter) => `\\X2\\${letter.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'`

function written(): { text: string; things: { part: Part; expressId: number; globalId: string }[] } {
  const lines: string[] = []
  let next = FIRST_LINE
  const put = (entity: string): string => {
    const id = `#${(next += 1)}`
    lines.push(`${id}=${entity};`)
    return id
  }
  const placed = ([x, y, z]: Triple, within: string): string =>
    put(`IFCLOCALPLACEMENT(${within},${put(`IFCAXIS2PLACEMENT3D(${put(`IFCCARTESIANPOINT((${real(x)},${real(y)},${real(z)}))`)},$,$)`)})`)
  const units = ['LENGTHUNIT.,.MILLI.,.METRE', 'AREAUNIT.,$,.SQUARE_METRE', 'VOLUMEUNIT.,$,.CUBIC_METRE'].map((unit) => put(`IFCSIUNIT(*,.${unit}.)`))
  const up = put('IFCDIRECTION((0.,0.,1.))')
  const context = put(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${put(`IFCAXIS2PLACEMENT3D(${put('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`)},$)`)
  const body = ([width, depth, height]: Triple): string => {
    const centre = put(`IFCAXIS2PLACEMENT2D(${put(`IFCCARTESIANPOINT((${real(width / 2)},${real(depth / 2)}))`)},$)`)
    const profile = put(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${centre},${real(width)},${real(depth)})`)
    const base = put(`IFCAXIS2PLACEMENT3D(${put('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`)
    const solid = put(`IFCEXTRUDEDAREASOLID(${profile},${base},${up},${real(height)})`)
    return put(`IFCPRODUCTDEFINITIONSHAPE($,$,(${put(`IFCSHAPEREPRESENTATION(${context},'Body','SweptSolid',(${solid}))`)}))`)
  }
  const project = put(`IFCPROJECT('${globalId(900)}',$,'Buerohaus',$,$,$,$,(${context}),${put(`IFCUNITASSIGNMENT((${units.join(',')}))`)})`)
  const ground = placed([0, 0, 0], '$')
  const site = put(`IFCSITE('${globalId(901)}',$,'Grundstueck',$,$,${ground},$,$,.ELEMENT.,$,$,$,$,$)`)
  const building = put(`IFCBUILDING('${globalId(902)}',$,'Buerohaus',$,$,${ground},$,$,.ELEMENT.,$,$,$)`)
  const floors = STOREYS.map(({ name, elevation }, index) => {
    const at = placed([0, 0, elevation * 1000], ground)
    return { at, id: put(`IFCBUILDINGSTOREY('${globalId(903 + index)}',$,${quoted(name)},$,$,${at},$,$,.ELEMENT.,${real(elevation * 1000)})`) }
  })
  put(`IFCRELAGGREGATES('${globalId(910)}',$,$,$,${project},(${site}))`)
  put(`IFCRELAGGREGATES('${globalId(911)}',$,$,$,${site},(${building}))`)
  put(`IFCRELAGGREGATES('${globalId(912)}',$,$,$,${building},(${floors.map(({ id }) => id).join(',')}))`)

  const tails: Record<string, string> = {
    IfcWall: ',$,.SOLIDWALL.',
    IfcSlab: ',$,.FLOOR.',
    IfcColumn: ',$,.COLUMN.',
    IfcSpace: ',$,.ELEMENT.,.INTERNAL.,$',
  }
  const ids = parts.map((part, index) => {
    const at = placed(part.at, floors[part.storey].at)
    const shape = body(part.size)
    const tail = part.type === 'IfcDoor' || part.type === 'IfcWindow' ? `,$,${real(part.size[2])},${real(part.size[0])},$,$,$` : tails[part.type]
    return put(`${part.type.toUpperCase()}('${globalId(index)}',$,${quoted(part.name)},$,$,${at},${shape}${tail})`)
  })
  floors.forEach(({ id }, storeyIndex) => {
    const inside = ids.filter((_, index) => parts[index].storey === storeyIndex && parts[index].type !== 'IfcSpace')
    const rooms = ids.filter((_, index) => parts[index].storey === storeyIndex && parts[index].type === 'IfcSpace')
    put(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${globalId(920 + storeyIndex)}',$,$,$,(${inside.join(',')}),${id})`)
    put(`IFCRELAGGREGATES('${globalId(930 + storeyIndex)}',$,$,$,${id},(${rooms.join(',')}))`)
  })
  const holes = openings.map(({ part, wall: host }, index) => {
    const at = placed([part.at[0], host.at[1] - 20, part.at[2]], floors[part.storey].at)
    const hole = put(`IFCOPENINGELEMENT('${globalId(500 + index)}',$,'Oeffnung',$,$,${at},${body([part.size[0], host.size[1] + 40, part.size[2]])},$,.OPENING.)`)
    put(`IFCRELVOIDSELEMENT('${globalId(600 + index)}',$,$,$,${ids[parts.indexOf(host)]},${hole})`)
    put(`IFCRELFILLSELEMENT('${globalId(700 + index)}',$,$,$,${hole},${ids[parts.indexOf(part)]})`)
    return { part: { ...host, type: 'IfcOpeningElement', name: 'Oeffnung', set: undefined, properties: undefined, quantities: undefined }, expressId: Number(hole.slice(1)), globalId: globalId(500 + index) }
  })
  const header = "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');\nFILE_NAME('buerohaus.ifc','2026-08-04T08:30:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n"
  return { text: `${header}${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`, things: [...ids.map((id, index) => ({ part: parts[index], expressId: Number(id.slice(1)), globalId: globalId(index) })), ...holes] }
}

const { text, things } = written()

export const BUILDING_IFC = text

export const BUILDING_ELEMENTS: BimElement[] = things.map(({ part, ...ids }) => ({
  ...ids,
  ifcType: part.type,
  name: part.name,
  description: null,
  predefinedType: null,
  objectType: null,
  tag: null,
  typeName: null,
  containerKind: 'storey',
  containerGlobalId: globalId(903 + part.storey),
  containerName: STOREYS[part.storey].name,
  storeyGlobalId: globalId(903 + part.storey),
  storeyName: STOREYS[part.storey].name,
  materials: [],
  classifications: [],
  properties: part.set && part.properties ? { [part.set]: part.properties } : {},
  quantities: part.quantities ? { BaseQuantities: part.quantities } : ({} as BimElement['quantities']),
}))

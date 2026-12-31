import { getAttributeNamesForSchema, getAttributeTypeForSchema, isInstantiable } from '@ifc-lite/parser'
import { notCarriedFrom } from '@/lib/bim/not-carried'
import { UNITS_PER_METRE, type CadPiece, type CadStateFrame } from './piece'
import { namedQuantities } from './quantity-names'
import { StepWriter, enumeration, ifcIdFor, ifcIdOfGuid, list, real, text } from './step-writer'

const SCHEMA = 'IFC4'
const NONE = '$'
const WITHOUT_CLASS: Readonly<Record<string, string>> = { Mesh: 'IfcGeographicElement', Zone: 'IfcSpace', Opening: 'IfcOpeningElement' }
const ANY_ELEMENT = 'IfcBuildingElementProxy'
const FILLINGS = new Set(['IfcDoor', 'IfcWindow'])
const OWN_PLACE = new Set(['GlobalId', 'OwnerHistory', 'ObjectPlacement', 'Representation'])
const COLOURLESS = { name: '', color: [0.8, 0.8, 0.8] as const, transparency: 0 }
const TRUE_FALSE: Readonly<Record<string, string>> = { true: '.T.', false: '.F.' }

type Classification = NonNullable<CadPiece['classifications']>[number]
type Storey = CadStateFrame['storeys'][number]

class ModelFile {
  readonly step = new StepWriter()
  private readonly origin: string
  private readonly context: string
  private readonly products = new Map<string, string>()
  private readonly sets = new Map<string, { definition: string; members: string[] }>()
  private readonly materials = new Map<string, { names: readonly string[]; members: string[] }>()

  private readonly classified = new Map<string, { place: Classification; members: string[] }>()

  constructor(
    private readonly key: string,
    private readonly frame: CadStateFrame
  ) {
    this.origin = this.placementAt(0)
    this.context = this.step.add('IfcGeometricRepresentationContext', NONE, text('Model'), '3', '1.E-5', this.origin, this.north())
  }

  write(pieces: Iterable<CadPiece>): void {
    const { step, frame, key } = this
    const project = step.add('IfcProject', text(frame.project ?? ifcIdFor(`${key}/project`)), NONE, text(frame.projectName), NONE, NONE, NONE, NONE, list([this.context]), this.units())
    const place = step.add('IfcLocalPlacement', NONE, this.origin)
    const site = step.add('IfcSite', text(frame.site ?? ifcIdFor(`${key}/site`)), NONE, text(frame.projectName), NONE, NONE, place, NONE, NONE, '.ELEMENT.', NONE, NONE, NONE, NONE, NONE)
    const building = step.add('IfcBuilding', text(frame.building ?? ifcIdFor(`${key}/building`)), NONE, text(frame.projectName), NONE, NONE, place, NONE, NONE, '.ELEMENT.', NONE, NONE, NONE)
    this.relate('IfcRelAggregates', 'site', project, [site])
    this.relate('IfcRelAggregates', 'building', site, [building])

    const storeys = [...frame.storeys].sort((a, b) => a.elevation - b.elevation)
    const floors = new Map(storeys.map((storey) => [storey.index, this.storey(storey, place)]))
    this.relate('IfcRelAggregates', 'storeys', building, [...floors.values()].map((floor) => floor.id))
    const outside = { id: building, ground: place, elements: [] as string[], rooms: [] as string[] }
    const hosted: CadPiece[] = []
    for (const piece of pieces) {
      if (classOf(piece) === 'IfcOpeningElement' && !piece.host) continue
      const floor = (piece.story === null ? undefined : floors.get(piece.story)) ?? outside
      const { id, ifcClass } = this.product(piece, floor.ground)
      if (ifcClass === 'IfcSpace') floor.rooms.push(id)
      else if (ifcClass !== 'IfcOpeningElement') floor.elements.push(id)
      if (piece.host) hosted.push(piece)
    }
    for (const [index, floor] of [...floors, ['outside', outside] as const]) {
      this.relate('IfcRelAggregates', `rooms/${index}`, floor.id, floor.rooms)
      if (floor.elements.length > 0) {
        step.add('IfcRelContainedInSpatialStructure', text(ifcIdFor(`${key}/elements/${index}`)), NONE, NONE, NONE, list(floor.elements), floor.id)
      }
    }
    for (const piece of hosted) this.cutInto(piece, place)
    this.relateShared()
    this.classify()
  }

  private north(): string {
    const { north } = this.frame
    return north === null ? NONE : this.step.add('IfcDirection', list([real(Math.cos(north)), real(Math.sin(north))]))
  }

  private placementAt(height: number): string {
    return this.step.once('IfcAxis2Placement3D', this.step.once('IfcCartesianPoint', list(['0.', '0.', real(height)])), NONE, NONE)
  }

  private units(): string {
    const { step } = this
    const units = [
      ['LENGTHUNIT', 'METRE'],
      ['AREAUNIT', 'SQUARE_METRE'],
      ['VOLUMEUNIT', 'CUBIC_METRE'],
      ['PLANEANGLEUNIT', 'RADIAN'],
    ].map(([kind, name]) => step.add('IfcSIUnit', '*', enumeration(kind), NONE, enumeration(name)))
    return step.add('IfcUnitAssignment', list(units))
  }

  private relate(entity: string, what: string, whole: string, parts: readonly string[]): void {
    if (parts.length > 0) this.step.add(entity, text(ifcIdFor(`${this.key}/${what}`)), NONE, NONE, NONE, whole, list(parts))
  }

  private storey(storey: Storey, place: string) {
    const level = this.step.add('IfcLocalPlacement', place, this.placementAt(storey.elevation))
    const id = this.step.add(
      'IfcBuildingStorey',
      text(storey.globalId ?? ifcIdFor(`${this.key}/storey/${storey.index}`)),
      NONE,
      text(storey.name || String(storey.index)),
      NONE,
      NONE,
      level,
      NONE,
      NONE,
      '.ELEMENT.',
      real(storey.elevation)
    )
    const ground = this.step.add('IfcLocalPlacement', level, this.placementAt(-storey.elevation))
    return { id, ground, elements: [] as string[], rooms: [] as string[] }
  }

  private product(piece: CadPiece, ground: string): { id: string; ifcClass: string } {
    const ifcClass = classOf(piece)
    const given: Record<string, string> = { Name: piece.elementId ?? '', Tag: piece.guid, ...piece.attributes }
    const args = getAttributeNamesForSchema(ifcClass, SCHEMA).map((name) => {
      if (name === 'GlobalId') return text(given.GlobalId || ifcIdOfGuid(piece.guid))
      if (name === 'ObjectPlacement') return ground
      if (name === 'Representation') return ifcClass === 'IfcOpeningElement' ? NONE : this.shape(piece)
      return OWN_PLACE.has(name) || !given[name] ? NONE : typed(getAttributeTypeForSchema(ifcClass, name, SCHEMA), given[name])
    })
    const id = this.step.add(ifcClass, ...args)
    this.products.set(piece.guid, id)
    this.describe(piece, ifcClass, id)
    return { id, ifcClass }
  }

  private shape(piece: CadPiece): string {
    const { step } = this
    const items = piece.bodies.filter((one) => one.faces.length > 0).map((one) => this.body(piece, one))
    if (items.length === 0) return NONE
    return step.add('IfcProductDefinitionShape', NONE, NONE, list([step.add('IfcShapeRepresentation', this.context, text('Body'), text('Tessellation'), list(items))]))
  }

  private body(piece: CadPiece, { points, faces }: CadPiece['bodies'][number]): string {
    const { step } = this
    const triples: string[] = []
    for (let at = 0; at < points.length; at += 3) {
      triples.push(list([points[at], points[at + 1], points[at + 2]].map((value) => real(value / UNITS_PER_METRE))))
    }
    const indexes = (ring: readonly number[]) => list(ring.map((at) => String(at + 1)))
    const written = faces.map(({ rings: [outline, ...holes] }) =>
      holes.length > 0
        ? step.add('IfcIndexedPolygonalFaceWithVoids', indexes(outline), list(holes.map(indexes)))
        : step.add('IfcIndexedPolygonalFace', indexes(outline))
    )
    const item = step.add('IfcPolygonalFaceSet', step.add('IfcCartesianPointList3D', list(triples)), NONE, list(written), NONE)
    this.paint(item, faces.map(({ surface }) => piece.surfaces[surface] ?? ''))
    return item
  }

  /** The most used surface styles the body, which every reader understands; the others are painted face by face. */
  private paint(item: string, surfaces: readonly string[]): void {
    const { step } = this
    const counted = new Map<string, number>()
    for (const one of surfaces) counted.set(one, (counted.get(one) ?? 0) + 1)
    const [main] = [...counted].sort(([, a], [, b]) => b - a)[0]
    const { name, transparency } = this.frame.surfaces[main] ?? COLOURLESS
    const rendering = step.once('IfcSurfaceStyleRendering', step.once('IfcColourRgb', NONE, ...this.colour(main)), real(transparency), NONE, NONE, NONE, NONE, NONE, NONE, '.NOTDEFINED.')
    step.add('IfcStyledItem', item, list([step.once('IfcSurfaceStyle', name ? text(name) : NONE, '.BOTH.', list([rendering]))]), NONE)
    if (counted.size === 1) return
    const used = [...counted.keys()]
    const palette = step.once('IfcColourRgbList', list(used.map((one) => list(this.colour(one)))))
    step.add('IfcIndexedColourMap', item, real(1 - transparency), palette, list(surfaces.map((one) => String(used.indexOf(one) + 1))))
  }

  private colour(surface: string): string[] {
    return (this.frame.surfaces[surface] ?? COLOURLESS).color.map(real)
  }

  private describe(piece: CadPiece, ifcClass: string, id: string): void {
    const { step } = this
    const bySet = Map.groupBy(piece.properties.filter((one) => one.value !== ''), (one) => one.set)
    for (const [set, properties] of bySet) {
      const values = properties.map((one) => {
        const value = measured(one.valueType, one.value)
        return one.enumerated
          ? step.once('IfcPropertyEnumeratedValue', text(one.name), NONE, list([value]), NONE)
          : step.once('IfcPropertySingleValue', text(one.name), NONE, value, NONE)
      })
      this.share(`${set}${values}`, id, () => step.add('IfcPropertySet', text(ifcIdFor(`${this.key}/${piece.guid}/${set}`)), NONE, text(set), NONE, list(values)))
    }
    const quantities = namedQuantities(piece.type, piece.quantities)
    if (quantities.length > 0) {
      const set = `Qto_${ifcClass.slice('Ifc'.length)}BaseQuantities`
      const values = quantities.map((one) => step.once(one.measure, text(one.name), NONE, NONE, real(one.value), NONE))
      this.share(`${piece.guid}/${set}`, id, () => step.add('IfcElementQuantity', text(ifcIdFor(`${this.key}/${piece.guid}/${set}`)), NONE, text(set), NONE, NONE, list(values)))
    }
    for (const place of piece.classifications ?? []) {
      const key = JSON.stringify([place.system, place.edition, place.code, place.name])
      const alike = this.classified.get(key) ?? { place, members: [] }
      alike.members.push(id)
      this.classified.set(key, alike)
    }
    if (piece.materials.length > 0 && ifcClass !== 'IfcSpace' && ifcClass !== 'IfcOpeningElement') {
      const alike = this.materials.get(piece.materials.join('\n')) ?? { names: piece.materials, members: [] }
      alike.members.push(id)
      this.materials.set(piece.materials.join('\n'), alike)
    }
  }

  private classify(): void {
    const { step } = this
    for (const [key, { place, members }] of this.classified) {
      const system = step.once('IfcClassification', NONE, place.edition ? text(place.edition) : NONE, NONE, text(place.system), NONE, NONE, NONE)
      const item = step.once('IfcClassificationReference', NONE, text(place.code), place.name ? text(place.name) : NONE, system, NONE, NONE)
      step.add('IfcRelAssociatesClassification', text(ifcIdFor(`${this.key}/classified/${key}`)), NONE, NONE, NONE, list(members), item)
    }
  }

  private share(key: string, member: string, define: () => string): void {
    const known = this.sets.get(key) ?? { definition: define(), members: [] }
    known.members.push(member)
    this.sets.set(key, known)
  }

  private relateShared(): void {
    const { step } = this
    for (const [key, { definition, members }] of this.sets) {
      step.add('IfcRelDefinesByProperties', text(ifcIdFor(`${this.key}/defines/${key}`)), NONE, NONE, NONE, list(members), definition)
    }
    for (const [key, { names, members }] of this.materials) {
      const materials = names.map((name) => step.once('IfcMaterial', text(name), NONE, NONE))
      const used = materials.length === 1 ? materials[0] : step.add('IfcMaterialList', list(materials))
      step.add('IfcRelAssociatesMaterial', text(ifcIdFor(`${this.key}/materials/${key}`)), NONE, NONE, NONE, list(members), used)
    }
  }

  /** The wall's own body already has the hole; the opening only says which wall a door or window belongs to. */
  private cutInto(piece: CadPiece, place: string): void {
    const host = piece.host && this.products.get(piece.host)
    const filling = this.products.get(piece.guid)
    if (!host || !filling) return
    const made = (what: string) => text(ifcIdFor(`${this.key}/${piece.guid}/${what}`))
    const fills = FILLINGS.has(classOf(piece))
    const opening = fills ? this.step.add('IfcOpeningElement', made('opening'), NONE, NONE, NONE, NONE, place, NONE, NONE, '.OPENING.') : filling
    if (!fills && classOf(piece) !== 'IfcOpeningElement') return
    this.step.add('IfcRelVoidsElement', made('voids'), NONE, NONE, NONE, host, opening)
    if (fills) this.step.add('IfcRelFillsElement', made('fills'), NONE, NONE, NONE, opening, filling)
  }
}

function classOf(piece: CadPiece): string {
  const named = piece.ifcType ?? WITHOUT_CLASS[piece.type]
  const usable = named && isInstantiable(named) && getAttributeNamesForSchema(named, SCHEMA).includes('ObjectPlacement')
  return usable ? named : ANY_ELEMENT
}

function typed(type: string | undefined, value: string): string {
  if (type?.endsWith('Enum')) return enumeration(value)
  if (type === 'IfcBoolean') return TRUE_FALSE[value.toLowerCase()] ?? NONE
  if (/(Measure|^IfcReal)$/.test(type ?? '')) return Number.isFinite(Number(value)) ? real(Number(value)) : NONE
  if (type === 'IfcInteger') return Number.isInteger(Number(value)) ? value : NONE
  return text(value)
}

function measured(type: string, value: string): string {
  const known = /^Ifc[A-Za-z]+$/.test(type) ? type : 'IfcLabel'
  const written = known === 'IfcLogical' ? (TRUE_FALSE[value.toLowerCase()] ?? '.U.') : typed(known, value)
  return written === NONE ? `IFCLABEL(${text(value)})` : `${known.toUpperCase()}(${written})`
}

/** The IFC of one state. The same state gives the same bytes, whenever and wherever it is built. */
export function stateIfc(
  state: { key: string; frame: CadStateFrame; pieces: Iterable<CadPiece>; at: Date },
  file: { name: string; by: string }
): Uint8Array {
  const model = new ModelFile(state.key, state.frame)
  const hidden = new Set(state.frame.hidden)
  const pieces = [...state.pieces].filter(({ guid, host }) => !hidden.has(guid) && !(host && hidden.has(host)))
  model.write(pieces)
  const allClassified = pieces.every(({ classifications }) => classifications !== undefined)
  const notCarried = notCarriedFrom(state.frame).filter((one) => one !== 'classifications' || !allClassified)
  return model.step.file({ ...file, at: state.at, notCarried })
}

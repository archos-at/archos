import { readDoorPassage } from './door-passage'
import { matchesType } from './ifc-type-variants'
import { toCentimetres, toMetres } from './length-units'
import { isOccupiedSpace } from './occupied-space'
import { decimal, round } from './reading-format'
import type {
  BimMissingProperty,
  BimReadElement,
  BimReadingFacts,
  BimReadingGroup,
  BimSubject,
  BimSubjectReadings,
  BimUnreadElement,
  Reading,
} from './reading-types'
import { dimensionProperty, externalFlag, numericProperty, property, quantity } from './rule-values'
import { ratedSoundReduction } from './sound-reduction'
import { classifyStorey, STOREY_LABEL } from './storey-position'
import type { BimElement } from './types'

const VISIBLE_ELEMENTS = 25

const CLEAR_HEIGHT = 'Qto_SpaceBaseQuantities.FinishCeilingHeight'
const NO_EXTERNAL_FLAG = 'nicht angegeben, ob das Bauteil außen liegt'

function readStairFlight(element: BimElement, facts: BimReadingFacts): Reading {
  const riser = toCentimetres(quantity(element, ['RiserHeight']) ?? dimensionProperty(element, ['RiserHeight']), facts.lengthScale)
  const tread = toCentimetres(quantity(element, ['TreadLength']) ?? dimensionProperty(element, ['TreadLength']), facts.lengthScale)
  if (riser === null || tread === null) {
    return { reading: 'Steigung oder Auftritt nicht im Modell veröffentlicht', missing: 'IfcStairFlight.RiserHeight / TreadLength' }
  }
  const [h, b, sum] = [riser, tread, 2 * riser + tread].map((value) => decimal(round(value, 2), 1))
  return { reading: `Steigung ${h} cm, Auftritt ${b} cm, 2h + b = ${sum} cm`, value: `${h} / ${b} cm`, order: riser }
}

function readRoomHeight(element: BimElement, facts: BimReadingFacts): Reading {
  const clear = toMetres(quantity(element, ['FinishCeilingHeight', 'ClearHeight']) ?? dimensionProperty(element, ['FinishCeilingHeight', 'ClearHeight']), facts.lengthScale)
  if (clear !== null) {
    const value = `${decimal(round(clear, 3), 2)} m`
    return { reading: `Lichte Raumhöhe ${value}`, value, order: clear }
  }
  const gross = toMetres(quantity(element, ['Height']) ?? dimensionProperty(element, ['Height']), facts.lengthScale)
  if (gross === null) return { reading: 'Keine Raumhöhe im Modell veröffentlicht', missing: CLEAR_HEIGHT }
  const height = `${decimal(round(gross, 3), 2)} m`
  return { reading: `Nur Brutto-Raumhöhe ${height}, die lichte Raumhöhe ist kleiner`, value: `< ${height}`, order: gross, missing: CLEAR_HEIGHT }
}

function readFireRating(element: BimElement, facts: BimReadingFacts): Reading {
  const rating = property(element, ['FireRating'])
  if (rating === null || String(rating).trim() === '') {
    return { reading: 'Kein Feuerwiderstand am Bauteil hinterlegt', missing: 'Pset_WallCommon.FireRating (bzw. Pset_*Common.FireRating)' }
  }
  const position = classifyStorey(element.storeyName, facts.storeys)
  const about = [
    position === null ? 'Geschoßlage nicht bestimmbar' : STOREY_LABEL[position],
    ...(property(element, ['LoadBearing']) === true ? [] : ['nicht angegeben, ob tragend']),
  ]
  return { reading: `Feuerwiderstand ${String(rating).trim()} (${about.join(', ')})`, value: String(rating).trim(), order: Number(/\d{2,3}/.exec(String(rating))?.[0] ?? 0) }
}

function readUValue(element: BimElement, missing: string, note = ''): Reading {
  const value = numericProperty(element, ['ThermalTransmittance'])
  if (value === null) return { reading: 'Kein U-Wert am Bauteil hinterlegt', missing }
  if (value <= 0) return { reading: `U = ${decimal(round(value), 2)} W/m²K ist kein möglicher Wert, vermutlich nicht gesetzt`, missing }
  const figure = `${decimal(round(value, 3), 2)} W/m²K`
  return { reading: `U = ${figure}${note}`, value: figure, order: value }
}

function readSoundReduction(element: BimElement): Reading {
  const missing = 'Pset_WallCommon.AcousticRating (bzw. Pset_SlabCommon.AcousticRating)'
  const rating = property(element, ['AcousticRating'])
  if (rating === null || String(rating).trim() === '') return { reading: 'Kein bewertetes Schalldämm-Maß hinterlegt', missing }
  const value = ratedSoundReduction(rating)
  if (value !== null && value <= 0) return { reading: `Schalldämm-Maß ${rating} ist kein möglicher Wert, vermutlich nicht gesetzt`, missing }
  const note = externalFlag(element) === null ? ` (${NO_EXTERNAL_FLAG})` : ''
  const figure = typeof rating === 'number' ? `${decimal(rating, 0)} dB` : String(rating).trim()
  return { reading: `Schalldämm-Maß ${figure}${note}`, value: figure, order: value ?? 0 }
}

/** What the check reads. The ids are the ones people's confirmations are stored under. */
export const BIM_SUBJECTS: readonly BimSubject[] = [
  { id: 'oib4-stair-rise-run-ratio', titleDe: 'Treppen: Steigung und Auftritt', ifcTypes: ['IfcStairFlight'], read: readStairFlight },
  {
    id: 'oib4-door-clear-width',
    titleDe: 'Türen: lichte Durchgangsbreite',
    ifcTypes: ['IfcDoor'],
    read: (element, facts) => readDoorPassage(element, facts.lengthScale),
  },
  { id: 'oib3-room-height', titleDe: 'Aufenthaltsräume: lichte Raumhöhe', ifcTypes: ['IfcSpace'], scope: isOccupiedSpace, read: readRoomHeight },
  {
    id: 'oib2-fire-resistance-load-bearing',
    titleDe: 'Tragende Bauteile: Feuerwiderstand',
    ifcTypes: ['IfcWall', 'IfcColumn', 'IfcBeam', 'IfcMember'],
    scope: (element) => property(element, ['LoadBearing']) !== false,
    read: readFireRating,
  },
  {
    id: 'oib6-u-value-external-wall',
    titleDe: 'Außenwände: Wärmedurchgangskoeffizient',
    ifcTypes: ['IfcWall', 'IfcWallStandardCase'],
    scope: (element) => externalFlag(element) !== false,
    read: (element) => readUValue(element, 'Pset_WallCommon.ThermalTransmittance', externalFlag(element) === null ? ` (${NO_EXTERNAL_FLAG})` : ''),
  },
  {
    id: 'oib6-u-value-window',
    titleDe: 'Fenster: Wärmedurchgangskoeffizient',
    ifcTypes: ['IfcWindow'],
    read: (element) => readUValue(element, 'Pset_WindowCommon.ThermalTransmittance'),
  },
  {
    id: 'oib5-sound-insulation-declared',
    titleDe: 'Trennbauteile: Schalldämm-Maß',
    ifcTypes: ['IfcWall', 'IfcWallStandardCase', 'IfcSlab'],
    scope: (element) => externalFlag(element) !== true,
    read: readSoundReduction,
  },
]

function readSubject(subject: BimSubject, elements: readonly BimElement[], facts: BimReadingFacts): BimSubjectReadings {
  const groups = new Map<string, BimReadingGroup & { order: number }>()
  const missing = new Map<string, number>()
  const unknowns: BimUnreadElement[] = []
  let read = 0
  let unread = 0
  for (const element of elements) {
    if (!matchesType(element, subject.ifcTypes) || subject.scope?.(element) === false) continue
    const { globalId, name, storeyName } = element
    const found: BimReadElement = { globalId, name, storeyName }
    const reading = subject.read(element, facts)
    if (reading.missing !== undefined) missing.set(reading.missing, (missing.get(reading.missing) ?? 0) + 1)
    if (reading.order === undefined) {
      unread += 1
      if (unknowns.length < VISIBLE_ELEMENTS) unknowns.push({ ...found, reading: reading.reading })
      continue
    }
    read += 1
    const group = groups.get(reading.reading) ?? { reading: reading.reading, value: reading.value, order: reading.order, total: 0, elements: [] }
    group.total += 1
    if (group.elements.length < VISIBLE_ELEMENTS) group.elements.push(found)
    groups.set(reading.reading, group)
  }
  const readings = [...groups.values()]
    .sort((a, b) => a.order - b.order || a.reading.localeCompare(b.reading))
    .map(({ order: _order, ...group }) => group)
  return {
    ruleId: subject.id,
    titleDe: subject.titleDe,
    read,
    unread,
    readings,
    unknowns,
    truncated: readings.some((group) => group.total > group.elements.length) || unread > unknowns.length,
    missing: [...missing]
      .map(([path, count]): BimMissingProperty => ({ path, elements: count }))
      .sort((a, b) => b.elements - a.elements || a.path.localeCompare(b.path)),
  }
}

export const readBimSubjects = (elements: readonly BimElement[], facts: BimReadingFacts): BimSubjectReadings[] =>
  BIM_SUBJECTS.map((subject) => readSubject(subject, elements, facts))

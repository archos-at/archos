import { toMetres } from './length-units'
import { decimal, measure, round } from './reading-format'
import type { BimElement } from './types'
import { dimensionProperty, property, quantity } from './rule-values'

/** IfcDoorTypeOperationEnum values whose passage is the frame's inside; a slider, folder or revolving door gives no such width. */
const SWINGING = new Set([
  'SINGLE_SWING_LEFT',
  'SINGLE_SWING_RIGHT',
  'DOUBLE_DOOR_SINGLE_SWING',
  'DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_LEFT',
  'DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_RIGHT',
  'DOUBLE_SWING_LEFT',
  'DOUBLE_SWING_RIGHT',
  'DOUBLE_DOOR_DOUBLE_SWING',
])

const MISSING = 'Qto_DoorBaseQuantities.ClearWidth'

/** Lichte Durchgangsbreite against a minimum: a published width, else frame inside from lining and operation type; the nominal width only ever fails. */
export function judgeDoorPassage(element: BimElement, lengthScale: number | null | undefined, minimum: number) {
  const threshold = `${decimal(minimum, 2)} m`
  const meets = (width: number) => width >= minimum
  const published = toMetres(quantity(element, ['ClearWidth']) ?? dimensionProperty(element, ['ClearWidth']), lengthScale)
  if (published !== null) {
    return {
      status: meets(published) ? ('pass' as const) : ('fail' as const),
      reading: `Lichte Durchgangsbreite ${measure(published, meets)} m — Schwellwert ≥ ${threshold}`,
    }
  }

  const nominalRaw = quantity(element, ['Width']) ?? dimensionProperty(element, ['OverallWidth', 'Width'])
  const nominal = toMetres(nominalRaw, lengthScale)
  if (nominal === null) {
    return { status: 'undecidable' as const, reading: 'Keine Breite im Modell veröffentlicht', missing: MISSING }
  }

  const lining = dimensionProperty(element, ['LiningThickness'])
  const operation = property(element, ['OperationType'])
  if (lining !== null && typeof operation === 'string' && SWINGING.has(operation) && nominalRaw !== null && nominalRaw > 2 * lining) {
    const width = toMetres(nominalRaw - 2 * lining, lengthScale) as number
    const source = `aus der Zarge: ${decimal(round(nominal, 3), 3)} − 2 × ${decimal(round(toMetres(lining, lengthScale) as number, 3), 3)} m`
    const reading = `Lichte Durchgangsbreite ${measure(width, meets, 3)} m (${source}) — Schwellwert ≥ ${threshold}`
    if (!meets(width)) return { status: 'fail' as const, reading }
    if (operation.startsWith('DOUBLE_DOOR') && !meets(width / 2)) {
      return { status: 'undecidable' as const, reading: `${reading}; nur mit beiden Flügeln offen, der Gehflügel ist nicht angegeben`, missing: MISSING }
    }
    return { status: 'pass' as const, reading }
  }

  if (!meets(nominal)) {
    return {
      status: 'fail' as const,
      reading:
        `Nennbreite ${measure(nominal, meets)} m — die lichte Durchgangsbreite ist kleiner und ` +
        `liegt damit unter dem Schwellwert von ${threshold}`,
    }
  }
  return {
    status: 'undecidable' as const,
    reading:
      `Nur die Nennbreite ${decimal(round(nominal), 2)} m als Obergrenze — die lichte ` +
      'Durchgangsbreite ist um Rahmen und Anschlag kleiner und ohne Zargenmaße nicht daraus ableitbar',
    missing: MISSING,
  }
}

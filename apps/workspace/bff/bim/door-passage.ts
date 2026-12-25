import { toMetres } from './length-units'
import { decimal, meetsLength, measure, missingLength, round } from './reading-format'
import type { BimElement } from './types'
import { dimensionProperty, numericProperty, property, quantity } from './rule-values'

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

function ownOverallWidth(element: BimElement): number | null {
  const value = element.properties.IfcDoor?.OverallWidth
  return typeof value === 'number' && value > 0 ? value : null
}

/** The part of the clear width the opening leaves take; null when a fixed part leaves it unstated. */
function leafShare(element: BimElement, double: boolean): number | null {
  const moving = numericProperty(element, ['SwingingPanels'])
  if (moving === null) return 1
  const fixed = (numericProperty(element, ['FixedPanels']) ?? 0) > 0
  const ratio = dimensionProperty(element, ['PanelWidth'])
  if (moving === (double ? 2 : 1) && ratio !== null) {
    const share = Math.min(ratio, 1)
    return fixed && share >= 1 ? null : share
  }
  return fixed || (!double && moving !== 1) ? null : 1
}

/** Lichte Durchgangsbreite against a minimum: a published width, else the door's own width less its lining; every other width only ever fails. */
export function judgeDoorPassage(element: BimElement, lengthScale: number | null | undefined, minimum: number) {
  const threshold = `${decimal(minimum, 2)} m`
  const meets = meetsLength((width) => width >= minimum)
  const published = toMetres(quantity(element, ['ClearWidth']) ?? dimensionProperty(element, ['ClearWidth']), lengthScale)
  if (published !== null) {
    const measured = `${measure(published, meets)} m`
    return {
      status: meets(published) ? ('pass' as const) : ('fail' as const),
      measured,
      misses: missingLength(published, minimum, 'schmal'),
      reading: `Lichte Durchgangsbreite ${measured} — Schwellwert ≥ ${threshold}`,
    }
  }

  const overall = toMetres(ownOverallWidth(element), lengthScale)
  const nominal =
    overall ?? toMetres(quantity(element, ['Width']) ?? dimensionProperty(element, ['OverallWidth', 'Width']), lengthScale)
  if (nominal === null) {
    return { status: 'undecidable' as const, reading: 'Keine Breite im Modell veröffentlicht', missing: MISSING }
  }

  const operation = String(property(element, ['OperationType']) ?? '')
  const double = operation.startsWith('DOUBLE_DOOR')
  const share = leafShare(element, double)
  const lining = toMetres(dimensionProperty(element, ['LiningThickness']), lengthScale)
  if (overall !== null && lining !== null && share !== null && SWINGING.has(operation) && overall > 2 * lining) {
    const width = (overall - 2 * lining) * share
    const part = share < 1 ? `, davon der Gehflügel ${decimal(share, 2)}` : ''
    const source = `aus der Zarge: ${decimal(round(overall, 3), 3)} − 2 × ${decimal(round(lining, 3), 3)} m${part}`
    if (double) {
      const reading = `Lichte Durchgangsbreite beide Flügel zusammen ${measure(width, meets, 3)} m (${source}) — Schwellwert ≥ ${threshold}`
      if (!meets(width)) return { status: 'fail' as const, reading }
      return { status: 'undecidable' as const, reading: `${reading}; der Gehflügel ist nicht angegeben`, missing: MISSING }
    }
    const reading = `Lichte Durchgangsbreite ${measure(width, meets, 3)} m (${source}) — Schwellwert ≥ ${threshold}`
    return { status: meets(width) ? ('pass' as const) : ('fail' as const), reading }
  }

  const bound = overall !== null && share !== null ? overall * share : nominal
  if (!meets(bound)) {
    return {
      status: 'fail' as const,
      reading:
        `Nennbreite ${measure(bound, meets)} m — die lichte Durchgangsbreite ist kleiner und ` +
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

import { toMetres } from './length-units'
import { decimal, round } from './reading-format'
import type { Reading } from './reading-types'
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

const metres = (value: number): string => `${decimal(round(value, 3), 2)} m`

/** The clear width a door publishes, else its own width less its lining; every other width is said to be only an upper bound. */
export function readDoorPassage(element: BimElement, lengthScale: number | null | undefined): Reading {
  const published = toMetres(quantity(element, ['ClearWidth']) ?? dimensionProperty(element, ['ClearWidth']), lengthScale)
  if (published !== null) return { reading: `Lichte Durchgangsbreite ${metres(published)}`, value: metres(published), order: published }

  const overall = toMetres(ownOverallWidth(element), lengthScale)
  const nominal =
    overall ?? toMetres(quantity(element, ['Width']) ?? dimensionProperty(element, ['OverallWidth', 'Width']), lengthScale)
  if (nominal === null) return { reading: 'Keine Breite im Modell veröffentlicht', missing: MISSING }

  const operation = String(property(element, ['OperationType']) ?? '')
  const double = operation.startsWith('DOUBLE_DOOR')
  const share = leafShare(element, double)
  const lining = toMetres(dimensionProperty(element, ['LiningThickness']), lengthScale)
  if (overall !== null && lining !== null && share !== null && SWINGING.has(operation) && overall > 2 * lining) {
    const width = (overall - 2 * lining) * share
    const part = share < 1 ? `, davon der Gehflügel ${decimal(share, 2)}` : ''
    const source = `aus der Zarge: ${decimal(round(overall, 3), 3)} − 2 × ${decimal(round(lining, 3), 3)} m${part}`
    return {
      reading: double
        ? `Lichte Durchgangsbreite beide Flügel zusammen ${metres(width)} (${source}); der Gehflügel allein ist nicht angegeben`
        : `Lichte Durchgangsbreite ${metres(width)} (${source})`,
      value: metres(width),
      order: width,
    }
  }

  const bound = overall !== null && share !== null ? overall * share : nominal
  return { reading: `Nur Nennbreite ${metres(bound)}, die lichte Durchgangsbreite ist kleiner`, value: `< ${metres(bound)}`, order: bound, missing: MISSING }
}

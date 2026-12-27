import { BIM_TAKEOFF_DIMENSION } from '@/lib/bim/schedule'
import type { BimUnits } from '@/lib/bim/types'

type Dimension = 'length' | 'area' | 'volume'

export const NAMED_QUANTITIES = [
  'NetSideArea',
  'GrossSideArea',
  'NetVolume',
  'GrossVolume',
  'NetFloorArea',
  'GrossFloorArea',
  'Length',
  'Width',
  'Height',
  'GrossArea',
  'NetArea',
  'Perimeter',
  'Depth',
  'Thickness',
] as const

export type NamedQuantity = (typeof NAMED_QUANTITIES)[number]

const BY_SUFFIX: readonly [RegExp, Dimension][] = [
  [/Area$/, 'area'],
  [/Volume$/, 'volume'],
  [/(Length|Width|Height|Depth|Thickness|Perimeter|Diameter|Radius)$/, 'length'],
]

export const isBaseQuantities = (setName: string): boolean => /^(Qto_\w*)?BaseQuantities$/.test(setName)

export const isNamedQuantity = (name: string): name is NamedQuantity => (NAMED_QUANTITIES as readonly string[]).includes(name)

export function quantityDimension(name: string): Dimension | null {
  return BIM_TAKEOFF_DIMENSION[name] ?? BY_SUFFIX.find(([pattern]) => pattern.test(name))?.[1] ?? null
}

/** A quantity in the unit the model declares for its dimension; millimetres stay whole, as a drawing writes them. */
export function formatQuantity(name: string, value: number, units: BimUnits | null | undefined, locale: string): string {
  const dimension = quantityDimension(name)
  const unit = dimension ? units?.[dimension]?.symbol : undefined
  const whole = unit === 'mm'
  const fixed = dimension !== null && !whole
  const number = value.toLocaleString(locale, { minimumFractionDigits: fixed ? 2 : 0, maximumFractionDigits: whole ? 0 : fixed ? 2 : 3 })
  return unit ? `${number} ${unit}` : number
}

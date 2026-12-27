import type { Translator } from '@/i18n'
import type { DimensionCheckData } from '@/shared/cards/schemas'
import { fmtDim } from './dimension-format'

export const pick = (
  dims: DimensionCheckData[],
  keywords: string[],
  unitIs?: string
): DimensionCheckData | undefined =>
  dims.find((d) => {
    const label = d.label.toLowerCase()
    if (keywords.some((k) => label.includes(k))) return true
    return unitIs != null && (d.unit ?? 'cm') === unitIs
  })

export const label = (d: DimensionCheckData, t: Translator): string => fmtDim(d.value, d.unit ?? 'cm', t)

const CENTIMETRES_PER: Record<string, number> = { mm: 0.1, cm: 1, m: 100 }

const inCentimetres = (d: DimensionCheckData | null | undefined, unitUnknown: number): number | null =>
  d?.value == null ? null : d.value * (CENTIMETRES_PER[d.unit ?? 'cm'] ?? unitUnknown)

export const toCentimetres = (d: DimensionCheckData | null | undefined): number | null => inCentimetres(d, 1)

export const toMetres = (d: DimensionCheckData | undefined): number | null => {
  const centimetres = inCentimetres(d, 100)
  return centimetres === null ? null : centimetres / 100
}

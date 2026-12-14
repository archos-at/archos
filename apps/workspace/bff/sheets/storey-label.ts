import type { Translator } from '@/i18n/translate'

const NAMED_STOREYS = new Set(['basement', 'lower_ground', 'ground', 'upper', 'mezzanine', 'attic'])
const NUMBERED_STOREY = /^(lower|upper)_([1-9]\d*)$/

export function storeyLabel(t: Translator, locale: string, storey: string): string | null {
  if (NAMED_STOREYS.has(storey)) return t(`sheets.storeys.${storey}`)
  const numbered = NUMBERED_STOREY.exec(storey)
  if (!numbered) return null
  const n = Number(numbered[2])
  if (numbered[1] === 'lower') return t('sheets.storeys.lower', { n })
  return t(`sheets.storeys.upperNumbered.${new Intl.PluralRules(locale, { type: 'ordinal' }).select(n)}`, { n })
}

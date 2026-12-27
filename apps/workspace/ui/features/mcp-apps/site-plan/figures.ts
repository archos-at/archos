import type { Locale } from '@/i18n'

const numberOf = (value: number, locale: Locale, digits: number): string =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)

export const metresOf = (value: number, locale: Locale): string => `${numberOf(value, locale, 2)} m`

export const squareMetresOf = (value: number, locale: Locale): string => `${numberOf(value, locale, 1)} m²`

export const shareOf = (part: number, whole: number, locale: Locale): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(whole > 0 ? part / whole : 0)

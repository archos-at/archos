import type { Locale } from '@/i18n/config'

const LANGUAGE_NAMES: Record<Locale, string> = { de: 'German', en: 'English' }

export const writtenLanguageLine = (locale: Locale): string =>
  `Write everything you write for the person in ${LANGUAGE_NAMES[locale]}: the body and the basis of each mark or ` +
  'finding, and your answer. Quote what a document prints exactly as it is printed, in its own language.'

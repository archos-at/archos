import type { Locale } from '@/i18n'
import { de } from './content/de'
import { en } from './content/en'
import { HOSTED_IN, MODEL_GATEWAY } from './content/subprocessors.generated'
import { legalSlugs, type LegalContent, type LegalDocument, type LegalSlug } from './types'

const contentByLocale: Record<Locale, LegalContent> = { en, de }

export function getLegalDocument(locale: Locale, slug: LegalSlug): LegalDocument {
  return contentByLocale[locale][slug]
}

export const hostedIn = (locale: Locale): string => HOSTED_IN[locale]

export const modelGateway = (): typeof MODEL_GATEWAY => MODEL_GATEWAY

export function legalNavEntries(locale: Locale): Array<{ slug: LegalSlug; title: string }> {
  return legalSlugs.map((slug) => ({ slug, title: contentByLocale[locale][slug].title }))
}

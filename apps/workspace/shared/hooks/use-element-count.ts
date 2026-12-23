'use client'

import { useCallback } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'

export const KNOWN_ELEMENT_TYPES: ReadonlySet<string> = new Set(Object.keys(cadCopy.messages.en.types))

/** „3 Wände“, and „3 Elemente“ where the kind has no word. */
export function useElementCount(): (type: string | null, count: number) => string {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  return useCallback(
    (type, count) => t(type !== null && KNOWN_ELEMENT_TYPES.has(type) ? `counts.${type}` : 'change.elements', { count, shown: formatCount(count, locale) }),
    [t, locale]
  )
}

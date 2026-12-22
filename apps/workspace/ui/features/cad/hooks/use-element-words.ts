'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CLAUSE_JOIN, formatCount } from '@/lib/format'
import type { StoryPlan } from '../lib/plan-shapes'
import { formatPair, type ValueWords } from '../lib/values'

const KNOWN_FIELDS = new Set(Object.keys(cadCopy.messages.en.fields))
const KNOWN_TYPES = new Set(Object.keys(cadCopy.messages.en.types))

export interface ElementWords {
  pair: (before: unknown, after: unknown) => { before: string; after: string }
  place: (type: string | null, story: number | null) => string
  count: (type: string | null, count: number) => string
  field: (name: string) => string
  plan: (plan: Pick<StoryPlan, 'story' | 'storyName'>) => string
}

export function useElementWords(): ElementWords {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useMemo<ValueWords>(
    () => ({ yes: t('table.yes'), no: t('table.no'), empty: t('table.empty') }),
    [t]
  )
  const typeName = (type: string): string => (KNOWN_TYPES.has(type) ? t(`types.${type}`) : type)
  return {
    pair: (before, after) => formatPair(before, after, locale, words),
    place: (type, story) =>
      [type ? typeName(type) : null, story === null ? null : t('table.story', { index: story })]
        .filter(Boolean)
        .join(CLAUSE_JOIN),
    count: (type, count) =>
      t(type !== null && KNOWN_TYPES.has(type) ? `counts.${type}` : 'change.elements', {
        count,
        shown: formatCount(count, locale),
      }),
    field: (name) => (KNOWN_FIELDS.has(name) ? t(`fields.${name}`) : name),
    plan: ({ story, storyName }) =>
      t('plan.label', {
        story: storyName ?? (story === null ? '' : t('table.story', { index: story })),
      }).trim(),
  }
}

'use client'

import { useCallback, useMemo } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CLAUSE_JOIN, formatCount } from '@/lib/format'
import type { CadChangeRow } from '@/lib/cad/wire'
import { countByType } from '../lib/change-table'
import type { StoryPlan } from '../lib/plan-shapes'
import { fieldWordOf, isSurface, measureOf } from '../lib/field-names'
import { formatPair, type ValueWords } from '../lib/values'

const KNOWN_FIELDS = new Set(Object.keys(cadCopy.messages.en.fields))
const KNOWN_TYPES = new Set(Object.keys(cadCopy.messages.en.types))

export interface ElementWords {
  pair: (before: unknown, after: unknown, field?: string | null) => { before: string; after: string }
  place: (type: string | null, story: number | null) => string
  count: (type: string | null, count: number) => string
  kinds: (rows: readonly CadChangeRow[]) => string
  part: (type: string | null, part: number, count: number) => string
  field: (name: string) => string
  /** The fields by name, and how far a size went where it is the same everywhere. */
  adjusted: (rows: readonly CadChangeRow[]) => string
  /** Whether these are nothing but surfaces, whose colour the CAD program does not tell. */
  surfaces: (fields: readonly string[]) => boolean
  plan: (plan: Pick<StoryPlan, 'story' | 'storyName'>) => string
}

export function useElementWords(): ElementWords {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const field = useCallback(
    (name: string): string => {
      const word = fieldWordOf(name, KNOWN_FIELDS)
      return word ? t(`fields.${word}`) : name
    },
    [t]
  )
  const words = useMemo<ValueWords>(
    () => ({ yes: t('table.yes'), no: t('table.no'), empty: t('table.empty'), field, measure: (name) => measureOf(fieldWordOf(name, KNOWN_FIELDS)) }),
    [t, field]
  )
  const pair: ElementWords['pair'] = (before, after, field) => formatPair(before, after, locale, words, field)
  const adjusted = (rows: readonly CadChangeRow[]): string => {
    const told = new Map<string, Set<string>>()
    for (const row of rows) {
      const word = fieldWordOf(row.field ?? '', KNOWN_FIELDS)
      const { before, after } = pair(row.before, row.after, row.field)
      const sized = word !== 'place' && measureOf(word) !== null && typeof row.before === 'number' && typeof row.after === 'number'
      const name = field(row.field ?? '')
      told.set(name, (told.get(name) ?? new Set()).add(sized ? ` (${before} → ${after})` : ''))
    }
    return [...told].map(([name, sizes]) => (sizes.size === 1 ? `${name}${[...sizes][0]}` : name)).join(', ')
  }
  const typeName = (type: string): string => (KNOWN_TYPES.has(type) ? t(`types.${type}`) : type)
  const count: ElementWords['count'] = (type, count) =>
    t(type !== null && KNOWN_TYPES.has(type) ? `counts.${type}` : 'change.elements', {
      count,
      shown: formatCount(count, locale),
    })
  return {
    pair,
    adjusted,
    surfaces: (fields) => fields.length > 0 && fields.every((name) => isSurface(fieldWordOf(name, KNOWN_FIELDS))),
    place: (type, story) =>
      [type ? typeName(type) : null, story === null ? null : t('table.story', { index: story })]
        .filter(Boolean)
        .join(CLAUSE_JOIN),
    count,
    kinds: (rows) =>
      new Intl.ListFormat(locale).format(
        countByType(rows, (type) => (KNOWN_TYPES.has(type) ? type : null)).map((kind) =>
          count(kind.type, kind.elements)
        )
      ),
    part: (type, part, count) =>
      t(type !== null && KNOWN_TYPES.has(type) ? `parts.${type}` : 'parts.elements', {
        part: formatCount(part, locale),
        count,
        shown: formatCount(count, locale),
      }),
    field,
    plan: ({ story, storyName }) =>
      t('plan.label', {
        story: storyName ?? (story === null ? '' : t('table.story', { index: story })),
      }).trim(),
  }
}

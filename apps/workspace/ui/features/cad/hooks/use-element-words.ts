'use client'

import { useCallback, useMemo } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CLAUSE_JOIN, formatCount } from '@/lib/format'
import type { CadMeasuredFrom } from '@/lib/cad/read-wire'
import type { CadChangeRow } from '@/lib/cad/wire'
import { commonPart, commonReference, commonType, countByType, kindsOf } from '../lib/change-table'
import type { StoryPlan } from '../lib/plan-shapes'
import { fieldWordOf, isGuessed, isOnPaper, isPlace, isSurface, measureOf, type FieldWord, type Measure } from '../lib/field-names'
import { formatPair, type ValueWords } from '../lib/values'
import { useToldFields } from './told-fields'

const KNOWN_FIELDS = new Set(Object.keys(cadCopy.messages.en.fields))
const KNOWN_TYPES = new Set(Object.keys(cadCopy.messages.en.types))

export interface ElementWords {
  /** A place is told by how far it went, with nothing before. */
  pair: (before: unknown, after: unknown, field?: string | null) => { before: string; after: string }
  place: (type: string | null, story: number | null) => string
  count: (type: string | null, count: number) => string
  kinds: (rows: readonly CadChangeRow[]) => string
  countable: (rows: readonly CadChangeRow[]) => boolean
  part: (type: string | null, part: number, count: number) => string
  counted: (rows: readonly CadChangeRow[], count: number) => string
  countedPart: (rows: readonly CadChangeRow[], part: number, count: number) => string
  field: (name: string) => string
  heading: (name: string, rows: readonly CadChangeRow[]) => string
  /** Each field by name, with every group of equal values before and after, and of how many of `total` elements it speaks where that is fewer. */
  computed: (rows: readonly CadChangeRow[], total?: number) => string
  adjusted: (rows: readonly CadChangeRow[], total?: number) => string
  written: (rows: readonly CadChangeRow[], total?: number) => WrittenField[]
  byKind: (rows: readonly CadChangeRow[]) => string
  /** Whether these are nothing but surfaces, whose colour the CAD program does not tell. */
  surfaces: (fields: readonly string[]) => boolean
  plan: (plan: Pick<StoryPlan, 'story' | 'storyName'>) => string
  story: (story: Pick<StoryPlan, 'story' | 'storyName'>) => string
}

type Pair = { before: string; after: string }
type Step = Pair & { elements: number }

interface WrittenStep {
  said: Pair
  shown: string | null
}

export interface WrittenField {
  name: string
  some: { part: string; shown: string } | null
  becomes: string | null
  steps: readonly WrittenStep[]
  more: string | null
  targets: readonly { after: string; had: readonly WrittenStep[]; others: string | null }[]
  moreTargets: string | null
}

export const STEPS_SHOWN = 4
const BEFORES_SHOWN = 3
export const KINDS_NAMED = 4

export function stepsOf(pairs: readonly Pair[]): Step[] {
  const steps = new Map<string, Step>()
  for (const { before, after } of pairs) {
    if (!after) continue
    const key = JSON.stringify([before, after])
    const step = steps.get(key)
    steps.set(key, { before, after, elements: (step?.elements ?? 0) + 1 })
  }
  return [...steps.values()].sort((a, b) => b.elements - a.elements)
}

export function useElementWords(): ElementWords {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { fields: told, largest } = useToldFields()
  const field = useCallback(
    (name: string): string => {
      const word = fieldWordOf(name, KNOWN_FIELDS)
      const theirs = isGuessed(name, KNOWN_FIELDS) ? told[name]?.name : undefined
      return theirs || (word ? t(`fields.${word}`) : name)
    },
    [t, told]
  )
  const measured = useCallback(
    (from: CadMeasuredFrom | undefined): string => {
      if (!from) return ''
      if (from.point !== 'story') return t(`measuredFrom.${from.point}`)
      return from.storyName ? t('measuredFrom.story', { story: from.storyName }) : t('measuredFrom.storyNumber', { index: from.story ?? '' })
    },
    [t]
  )
  const named = (name: string | null, from: CadMeasuredFrom | undefined): string => [field(name ?? ''), measured(from)].filter(Boolean).join(' ')
  const isNameless = (name: string | null): boolean => name !== null && !told[name]?.name && fieldWordOf(name, KNOWN_FIELDS) === 'other'
  const measure = useCallback((name: string): Measure | null => told[name]?.measure ?? measureOf(fieldWordOf(name, KNOWN_FIELDS)), [told])
  const words = useMemo<ValueWords>(
    () => ({ yes: t('table.yes'), no: t('table.no'), empty: t('table.empty'), field, measure }),
    [t, field, measure]
  )
  const paper = (before: unknown, after: unknown, word: FieldWord | null): Pair | null => {
    if (word !== 'scale' && !isOnPaper(word)) return null
    const print = (value: unknown): string => {
      const said = formatPair(null, value, locale, words).after
      if (typeof value !== 'number') return said
      return word === 'scale' ? `1:${said}` : `${said}\u00A0mm`
    }
    return { before: print(before), after: print(after) }
  }
  const pair: ElementWords['pair'] = (before, after, field) =>
    paper(before, after, fieldWordOf(field ?? '', KNOWN_FIELDS)) ??
    (typeof before === 'number' && typeof after === 'number' && isPlace(fieldWordOf(field ?? '', KNOWN_FIELDS))
      ? { before: '', after: t('change.shifted', { by: formatPair(null, Math.abs(after - before), locale, words, field).after }) }
      : formatPair(before, after, locale, words, field, largest.get(field ?? '')))
  const written = (rows: readonly CadChangeRow[], total?: number): WrittenField[] => {
    const pairs = new Map<string, { said: string; own: Pair[] }>()
    for (const { field: name, before, after, measuredFrom } of rows) {
      const said = named(name, measuredFrom)
      const told = before != null || after != null
      const key = isNameless(name) ? `${said} ${name}` : said
      pairs.set(key, { said, own: [...(pairs.get(key)?.own ?? []), told ? pair(before, after, name) : { before: '', after: '' }] })
    }
    return [...pairs.values()].map(({ said: name, own }) => {
      const steps = stepsOf(own)
      const sum = (some: readonly Step[]): number => some.reduce((all, { elements }) => all + elements, 0)
      const count = (elements: number): string => formatCount(elements, locale)
      const each = steps.every(({ elements }) => elements === 1)
      const elements = sum(steps)
      const rest = sum(steps.slice(STEPS_SHOWN))
      const told = (step: Step): WrittenStep => ({ said: step, shown: each ? null : count(step.elements) })
      const targets = [...Map.groupBy(steps, ({ after }) => after)].sort(([, a], [, b]) => sum(b) - sum(a))
        .map(([after, had]) => [after, had.toSorted((a, b) => b.elements - a.elements || a.before.localeCompare(b.before, locale))] as const)
      const restOfTargets = targets.slice(STEPS_SHOWN).reduce((all, [, had]) => all + sum(had), 0)
      return {
        name,
        some: total !== undefined && elements > 0 && elements < total ? { part: count(elements), shown: count(total) } : null,
        becomes: steps.length > 0 && steps.every(({ after }) => after === steps[0].after) ? steps[0].after : null,
        steps: steps.slice(0, STEPS_SHOWN).map(told),
        more: rest > 0 ? t('change.otherValues', { shown: count(rest) }) : null,
        targets: targets.slice(0, STEPS_SHOWN).map(([after, had]) => {
          const others = sum(had.slice(BEFORES_SHOWN))
          return { after, had: had.slice(0, BEFORES_SHOWN).map(told), others: others > 0 ? t('change.otherBefore', { shown: count(others) }) : null }
        }),
        moreTargets: restOfTargets > 0 ? t('change.otherValues', { shown: count(restOfTargets) }) : null,
      }
    })
  }
  const fieldsWithSteps = (rows: readonly CadChangeRow[], total?: number): string =>
    written(rows, total)
      .map(({ name, some, steps, more }) => {
        const went = steps.map(({ said: { before, after }, shown }) => {
          const step = before ? `${before} → ${after}` : after
          return shown && steps.length > 1 ? t('change.valueStep', { shown, step }) : step
        })
        const all = [...went, ...(more ? [more] : [])].join('; ')
        return [some ? t('change.someOf', { field: name, ...some }) : name, all && `(${all})`].filter(Boolean).join(' ')
      })
      .join(', ')
  const adjusted = fieldsWithSteps
  const typeName = (type: string): string => (KNOWN_TYPES.has(type) ? t(`types.${type}`) : '')
  const count: ElementWords['count'] = (type, count) =>
    t(type !== null && KNOWN_TYPES.has(type) ? `counts.${type}` : 'change.elements', {
      count,
      shown: formatCount(count, locale),
    })
  const part: ElementWords['part'] = (type, part, count) =>
    t(type !== null && KNOWN_TYPES.has(type) ? `parts.${type}` : 'parts.elements', {
      part: formatCount(part, locale),
      count,
      shown: formatCount(count, locale),
    })
  const byKind: ElementWords['byKind'] = (rows) => {
    const kinds = kindsOf(rows)
    const named = kinds.length > KINDS_NAMED + 1 ? kinds.slice(0, KINDS_NAMED) : kinds
    const rest = kinds.slice(named.length).reduce((sum, kind) => sum + kind.elements, 0)
    return [
      ...named.map(({ type, part, elements }) =>
        part ? t('change.ofPart', { name: part, shown: formatCount(elements, locale) }) : count(type, elements)
      ),
      ...(rest > 0 ? [t('change.otherKinds', { count: rest, shown: formatCount(rest, locale) })] : []),
    ].join(', ')
  }
  return {
    pair,
    adjusted,
    written,
    byKind,
    surfaces: (fields) => fields.length > 0 && fields.every((name) => isSurface(fieldWordOf(name, KNOWN_FIELDS))),
    place: (type, story) =>
      [type ? typeName(type) : null, story === null ? null : t('table.story', { index: story })]
        .filter(Boolean)
        .join(CLAUSE_JOIN),
    count,
    countable: (rows) => rows.some(({ type }) => type !== null && KNOWN_TYPES.has(type)),
    kinds: (rows) =>
      new Intl.ListFormat(locale).format(
        countByType(rows, (type) => (KNOWN_TYPES.has(type) ? type : null)).map((kind) =>
          count(kind.type, kind.elements)
        )
      ),
    part,
    counted: (rows, many) => {
      const name = commonPart(rows)
      return name ? t('change.ofPart', { name, shown: formatCount(many, locale) }) : count(commonType(rows), many)
    },
    countedPart: (rows, some, many) => {
      const name = commonPart(rows)
      return name
        ? t('change.partOfPart', { name, part: formatCount(some, locale), shown: formatCount(many, locale) })
        : part(commonType(rows), some, many)
    },
    field,
    heading: (name, rows) => named(name, commonReference(rows)),
    computed: fieldsWithSteps,
    story: ({ story, storyName }) => storyName || t('table.story', { index: story ?? '' }),
    plan: ({ story, storyName }) =>
      t('plan.label', {
        story: storyName ?? (story === null ? '' : t('table.story', { index: story })),
      }).trim(),
  }
}

import { parseNumber } from './quantities'
import type { ProjectKey } from '@/lib/text/answer-directives'

export interface CaseRange {
  kind: 'range'
  min: number | null
  max: number | null
  minStrict: boolean
  maxStrict: boolean
}

export type CaseDescriptor = { kind: 'class'; values: number[] } | CaseRange | { kind: 'text'; value: string }

export type CaseKind = CaseDescriptor['kind']

export const caseKindFor = (key: ProjectKey): CaseKind =>
  key === 'building_class' ? 'class' : key === 'use' || key === 'state' ? 'text' : 'range'

const CLASS_PREFIX = String.raw`(?:\bgk|geb(?:ä|ae)udeklassen?)`
const CLASS = new RegExp(String.raw`(?:\b(bis|ab)\s+)?${CLASS_PREFIX}\s*([1-5])\b`, 'i')
const NEXT_CLASS = new RegExp(
  String.raw`^\s*(–|-|bis\b|to\b|und\b|and\b|oder\b|or\b|,|/|&|\+)\s*(?:${CLASS_PREFIX}\s*([1-5])\b|([1-5])\b(?![.,]?\d|\s*(?!(?:und|oder|bis|and|or|to)\b)\p{L}))`,
  'iu'
)
const SPANS = /^(–|-|bis|to)$/i

const classesFrom = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)

export function parseCaseClasses(text: string): number[] | null {
  const first = CLASS.exec(text)
  if (!first) return null
  let last = Number(first[2])
  const bound = first[1]?.toLowerCase()
  const values = bound === 'bis' ? classesFrom(1, last) : bound === 'ab' ? classesFrom(last, 5) : [last]
  let rest = text.slice(first.index + first[0].length)
  for (let next = NEXT_CLASS.exec(rest); next; next = NEXT_CLASS.exec(rest)) {
    const value = Number(next[2] ?? next[3])
    values.push(...(SPANS.test(next[1]) ? classesFrom(last + 1, value) : [value]))
    last = value
    rest = rest.slice(next[0].length)
  }
  return [...new Set(values)]
}

const NUMBER = String.raw`\d[\d.,]*`
const BELOW = String.raw`(?:nicht|not|no)\s+(?:mehr als|more than|über|over|above)|bis|≤|<=|<|max\.?|maximal|höchstens|up to|under`
const ABOVE = String.raw`(?:nicht|not|no)\s+(?:weniger als|less than|unter|under)|über|mehr als|>=|≥|>|ab|mind\.?|mindestens|over|above|from`
const BETWEEN = new RegExp(
  String.raw`(?:(${ABOVE})\s*)?(${NUMBER})\s*[^\d\s–-]{0,3}\s*(?:–|-|bis|to)\s*(?:(≤|<=|<)\s*)?(${NUMBER})`,
  'i'
)
const BOUND = new RegExp(String.raw`(${BELOW}|${ABOVE})\s*(${NUMBER})`, 'gi')
const IS_BELOW = new RegExp(`^(?:${BELOW})$`, 'i')

const isStrictAbove = (word: string | undefined): boolean => /^(über|mehr als|>|over|above)$/i.test(word ?? '')

export function parseCaseRange(text: string): CaseRange | null {
  const between = BETWEEN.exec(text)
  if (between) {
    const min = parseNumber(between[2])
    const max = parseNumber(between[4])
    if (min !== null && max !== null && min < max) {
      return { kind: 'range', min, max, minStrict: isStrictAbove(between[1]), maxStrict: between[3] === '<' }
    }
  }
  const range: CaseRange = { kind: 'range', min: null, max: null, minStrict: false, maxStrict: false }
  for (const [, written, number] of text.matchAll(BOUND)) {
    const value = parseNumber(number)
    if (value === null) return null
    const word = written.toLowerCase()
    if (IS_BELOW.test(word)) {
      if (range.max !== null) continue
      range.max = value
      range.maxStrict = word === '<' || word === 'under'
    } else {
      if (range.min !== null) continue
      range.min = value
      range.minStrict = isStrictAbove(word)
    }
  }
  if (range.min === null && range.max === null) return null
  return range.min !== null && range.max !== null && range.min >= range.max ? null : range
}

function chainRanges(ranges: CaseRange[]): CaseRange[] {
  return ranges.map((range, index) => {
    const before = ranges[index - 1]
    if (range.min !== null || !before || before.max === null) return range
    if (range.max !== null && range.max <= before.max) return range
    return { ...range, min: before.max, minStrict: !before.maxStrict }
  })
}

export function parseCases(kind: CaseKind, texts: readonly string[]): CaseDescriptor[] | null {
  if (texts.length < 2) return null
  if (kind === 'class') {
    const classes = texts.map(parseCaseClasses)
    return classes.every((values) => values !== null) ? classes.map((values) => ({ kind: 'class', values: values as number[] })) : null
  }
  if (kind === 'range') {
    const ranges = texts.map(parseCaseRange)
    return ranges.every((range) => range !== null) ? chainRanges(ranges as CaseRange[]) : null
  }
  const words = texts.map((text) => text.trim()).filter(Boolean)
  return words.length === texts.length ? words.map((value) => ({ kind: 'text', value })) : null
}

const inRange = (range: CaseRange, value: number): boolean =>
  (range.min === null || (range.minStrict ? value > range.min : value >= range.min)) &&
  (range.max === null || (range.maxStrict ? value < range.max : value <= range.max))

const fold = (text: string) => text.toLocaleLowerCase('de').replace(/\s+/g, ' ').trim()

export function matchCase(cases: readonly CaseDescriptor[], value: { number: number | null; text: string | null }): number {
  return cases.findIndex((entry) => {
    if (entry.kind === 'class') return value.number !== null && entry.values.includes(value.number)
    if (entry.kind === 'range') return value.number !== null && inRange(entry, value.number)
    if (!value.text) return false
    const have = fold(value.text)
    const want = fold(entry.value)
    return have === want || have.split(/,\s*/).includes(want) || want.includes(have)
  })
}

export interface RulerTick {
  at: number
  value: number
}

export interface RulerSegment {
  from: number
  to: number
  label: string
  holds: boolean
}

export interface Ruler {
  ticks: RulerTick[]
  segments: RulerSegment[]
  pin: number
  nearest: { delta: number; direction: 'below' | 'above'; label: string } | null
}

export function rulerOf(cases: readonly CaseDescriptor[], labels: readonly string[], value: number): Ruler | null {
  const ranges = cases.filter((entry): entry is CaseRange => entry.kind === 'range')
  if (ranges.length !== cases.length || ranges.length < 2) return null
  const bounds = [...new Set(ranges.flatMap((range) => [range.min, range.max]).filter((bound): bound is number => bound !== null))].sort(
    (a, b) => a - b
  )
  if (bounds.length < 1) return null
  const lowest = Math.min(0, bounds[0], value)
  const highest = Math.max(bounds[bounds.length - 1], value)
  const top = highest + Math.max((highest - lowest) * 0.18, 1)
  const at = (x: number) => ((x - lowest) / (top - lowest)) * 100
  const holds = matchCase(cases, { number: value, text: null })
  const segments = ranges.map((range, index) => ({
    from: at(range.min ?? lowest),
    to: at(range.max ?? top),
    label: labels[index] ?? '',
    holds: index === holds,
  }))
  const next = ranges
    .map((range, index) => ({ min: range.min, index }))
    .filter((entry): entry is { min: number; index: number } => entry.min !== null && entry.min >= value && entry.index !== holds)
    .sort((a, b) => a.min - b.min)[0]
  let nearest: Ruler['nearest'] = null
  if (next) nearest = { delta: next.min - value, direction: 'below', label: labels[next.index] ?? '' }
  else if (holds >= 0 && ranges[holds].min !== null) {
    nearest = { delta: value - (ranges[holds].min as number), direction: 'above', label: labels[holds] ?? '' }
  }
  return { ticks: bounds.map((bound) => ({ at: at(bound), value: bound })), segments, pin: at(value), nearest }
}

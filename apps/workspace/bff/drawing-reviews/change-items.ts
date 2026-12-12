import type { NewAnnotationValues } from '@/lib/annotations/repository'
import {
  MAX_ANNOTATION_BASIS,
  MAX_ANNOTATION_BODY,
  MAX_ANNOTATION_TITLE,
  SHARED_WITH_ALL,
  type ChangeFacts,
  type ChangeGuard,
  type ChangeItemKind,
} from '@/lib/annotations/types'
import { changeWords } from '@/lib/documents/revision-change-words'
import type { CompareChange } from '@/lib/documents/revision-compare-types'
import type { Translator } from '@/i18n/translate'
import type { EngineChange } from './revision-changes-backend'

type Box = { x: number; y: number; w: number; h: number }
type Shift = { x: number; y: number }

export interface BackendChange {
  page: number
  x: number
  y: number
  w: number
  h: number
  label: string
  before_box: Box
  change: CompareChange
  area: string | null
  guard: ChangeGuard | null
  move: { before?: Box; shift_mm: Shift; shift_m: Shift | null; scale: number | null } | null
}

const SMALLEST_SHARE = 0.0005
const MAX_ITEM_FIGURES = 3

export function itemBoxOf(box: Box): Box {
  return {
    x: box.x,
    y: box.y,
    w: Math.min(Math.max(box.w, SMALLEST_SHARE), 1 - box.x),
    h: Math.min(Math.max(box.h, SMALLEST_SHARE), 1 - box.y),
  }
}

export function asItemChange(change: EngineChange, page: number): BackendChange {
  const { x, y, w, h } = itemBoxOf(change.newer_box)
  return {
    page,
    x,
    y,
    w,
    h,
    label: '',
    before_box: change.older_box ?? change.newer_box,
    change: {
      figures: change.figures.slice(0, MAX_ITEM_FIGURES),
      more_figures: Math.max(0, change.figures.length - MAX_ITEM_FIGURES),
      lines: change.lines,
      markup: change.markup,
    },
    area: change.area,
    guard: change.guard,
    move: change.move ? { before: change.move.before, shift_mm: change.move.shift_mm, shift_m: change.move.shift_m, scale: change.move.scale } : null,
  }
}

const FACT_MAX = 120
const AREA_MAX = 60
const CM_PER_M = 100

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

const fact = (text: string | null | undefined, max = FACT_MAX): string | null => {
  const clipped = text ? clip(text, max) : ''
  return clipped === '' ? null : clipped
}

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

function leadFigure(change: BackendChange['change']): { before: string | null; after: string | null } | null {
  const figure = change.figures.find((one) => one.kind === 'changed') ?? change.figures[0]
  return figure ? { before: fact(figure.before), after: fact(figure.after) } : null
}

export function changeKindOf(found: { move: object | null; change: { figures: readonly unknown[] } }): ChangeItemKind {
  if (found.move) return 'moved'
  return found.change.figures.length > 0 ? 'value' : 'drawing'
}

export function movedBy(move: NonNullable<BackendChange['move']>, locale: string): string {
  const format = (value: number, digits: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)
  if (move.shift_m) {
    const metres = Math.hypot(move.shift_m.x, move.shift_m.y)
    return metres < 1 ? `${format(Math.round(metres * CM_PER_M), 0)} cm` : `${format(metres, 2)} m`
  }
  return `${format(Math.hypot(move.shift_mm.x, move.shift_mm.y), 1)} mm`
}

const onPage = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000

/** Where a moved piece stood before, on the newer page: the dashed line. Nothing for a change in place. */
function beforeBoxOf(found: BackendChange): ChangeFacts['beforeBox'] {
  const before = found.move?.before
  if (!before) return null
  const x = onPage(before.x)
  const y = onPage(before.y)
  const w = onPage(Math.min(before.w, 1 - x))
  const h = onPage(Math.min(before.h, 1 - y))
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

export function changeFactsOf(found: BackendChange, revision: number | null): ChangeFacts {
  const figure = leadFigure(found.change)
  return {
    revision: revision !== null && revision >= 1 ? revision : null,
    guard: found.guard,
    kind: changeKindOf(found),
    area: fact(found.area, AREA_MAX),
    before: figure?.before ?? null,
    after: figure?.after ?? null,
    beforeBox: beforeBoxOf(found),
  }
}

/** "Unit 4 window 2.10, was 1.80 m", "Unit 9 bath wall moved by 10 cm", "Unit 10 shaft removed". */
export function changeTitle(t: Translator, found: BackendChange, locale: string): string {
  const area = fact(found.area, AREA_MAX)
  const where = (key: string, values: Record<string, string | number> = {}) =>
    area ? t(`${key}In`, { area, ...values }) : capitalized(t(key, values))
  const figure = leadFigure(found.change)
  const text = (() => {
    if (found.change.markup) return t('compare.markupAdded')
    if (found.move) return where('review.changeItem.moved', { distance: movedBy(found.move, locale) })
    if (figure?.before && figure.after)
      return where('review.changeItem.value', { before: figure.before, after: figure.after })
    if (figure?.after) return where('review.changeItem.added', { after: figure.after })
    if (figure?.before) return where('review.changeItem.removed', { before: figure.before })
    if (found.change.lines) return where('review.changeItem.lines', { lines: t(`compare.lines.${found.change.lines}`) })
    return where('review.changeItem.some')
  })()
  return clip(text, MAX_ANNOTATION_TITLE)
}

export interface ChangeItemContext {
  t: Translator
  locale: string
  revision: number | null
  olderRevision: number | null
  comparisonId: string
}

/** One difference nobody asked for, as an item of kind change on the newer sheet (ADR-0215). */
export function changeItemOf(found: BackendChange, foundAt: number, context: ChangeItemContext): NewAnnotationValues {
  const { t } = context
  const basis = context.olderRevision
    ? t('review.changeItem.basis', { older: context.olderRevision, page: found.page })
    : t('review.changeItem.basisPlain', { page: found.page })
  return {
    page: found.page,
    shape: 'region',
    x: found.x,
    y: found.y,
    w: Math.min(found.w, 1 - found.x),
    h: Math.min(found.h, 1 - found.y),
    kind: 'change',
    title: changeTitle(t, found, context.locale),
    body: clip(changeWords(t, found.change), MAX_ANNOTATION_BODY),
    basis: clip(basis, MAX_ANNOTATION_BASIS),
    assigneeUserId: null,
    dueOn: null,
    sharedWith: [SHARED_WITH_ALL],
    change: changeFactsOf(found, context.revision),
    foundIn: context.comparisonId,
    foundAt,
  }
}

import type { AnnotationView } from '@/lib/annotations/types'
import type {
  AnswerView,
  ChangeView,
  ComparisonReasonCode,
  ComparisonView,
  RevisionChangesResponse,
} from '@/lib/drawing-reviews/changes-wire'

/** Two points picked on both Fassungen help a page that could not be laid on the other; they do not help a scan, a missing sheet or a redrawn one. */
export const POINTS_HELP: ReadonlySet<ComparisonReasonCode> = new Set(['axes_unread', 'page_size', 'few_shared', 'points_apart'])

/** From this width of the drawn sheet a change mark's label says its words; below it, at sheet zoom, it says „△“ (ADR-0218). */
export const WORDS_FROM_PX = 1400

export type PageWord = 'aligned' | 'pending' | 'redrawn' | 'scan' | 'new_sheet' | 'failed'

export interface ChangePage {
  page: number
  word: PageWord
  comparison: ComparisonView
  changes: ChangeView[]
}

const said = (row: Pick<ComparisonView, 'reasons'>, reason: ComparisonReasonCode): boolean =>
  row.reasons.some((one) => one.reason === reason)

export function pageWord(row: Pick<ComparisonView, 'state' | 'reasons'>): PageWord {
  if (row.state === 'aligned') return 'aligned'
  if (row.state === 'pending') return 'pending'
  if (said(row, 'too_different')) return 'redrawn'
  if (said(row, 'scanned')) return 'scan'
  if (said(row, 'page_missing')) return 'new_sheet'
  return 'failed'
}

const readingOrder = (a: ChangeView, b: ChangeView): number => a.page - b.page || a.foundAt - b.foundAt

export function changePages(response: Pick<RevisionChangesResponse, 'comparisons' | 'changes'>): ChangePage[] {
  const byPage = new Map<number, ChangeView[]>()
  for (const change of [...response.changes].sort(readingOrder)) {
    const listed = byPage.get(change.page)
    if (listed) listed.push(change)
    else byPage.set(change.page, [change])
  }
  return [...response.comparisons]
    .sort((a, b) => a.page - b.page)
    .map((comparison) => {
      const word = pageWord(comparison)
      return { page: comparison.page, word, comparison, changes: word === 'aligned' ? (byPage.get(comparison.page) ?? []) : [] }
    })
}

export const listedChanges = (pages: readonly ChangePage[]): ChangeView[] => pages.flatMap((page) => page.changes)

export const marksOn = (pages: readonly ChangePage[], page: number): ChangeView[] =>
  pages.find((entry) => entry.page === page)?.changes ?? []

export type ComparedState = 'none' | 'pending' | 'scan' | 'compared'

export interface ComparedSummary {
  state: ComparedState
  changes: number
  guarded: number
  declared: { before: string | null; after: string | null }
}

export function comparedSummary(pages: readonly ChangePage[]): ComparedSummary {
  const changes = listedChanges(pages)
  const declared = pages.map((page) => page.comparison.declared?.index).find((index) => index && (index.before || index.after))
  const summary = {
    changes: changes.length,
    guarded: changes.filter((change) => change.guard === 'fire_rating').length,
    declared: { before: declared?.before ?? null, after: declared?.after ?? null },
  }
  if (pages.length === 0) return { state: 'none', ...summary }
  if (pages.some((page) => page.word === 'pending')) return { state: 'pending', ...summary }
  if (pages.every((page) => page.word === 'scan')) return { state: 'scan', ...summary }
  return { state: 'compared', ...summary }
}

export type FassungName = { index: string } | { number: number } | null

export function fassungName(index: string | null | undefined, number: number | null | undefined): FassungName {
  if (index) return { index }
  if (number) return { number }
  return null
}

export const carriedHere = (annotations: readonly AnnotationView[]): AnnotationView[] =>
  annotations.filter((annotation) => annotation.canUndoCarry === true && annotation.status === 'open')

type Box = { x: number; y: number; w: number; h: number }

const meet = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** The open Anmerkung the comparison answered with a change at its place, where that place meets this change; none once it is settled. */
export function askedBy(
  change: Pick<ChangeView, 'page' | 'newerBox'>,
  answers: readonly AnswerView[],
  annotations: readonly AnnotationView[]
): AnnotationView | null {
  for (const answer of answers) {
    if (answer.state !== 'changed_here' || !answer.placed || answer.placed.page !== change.page) continue
    if (!meet(answer.placed, change.newerBox)) continue
    const annotation = annotations.find((one) => one.id === answer.annotationId)
    if (annotation?.status === 'open') return annotation
  }
  return null
}

const CONTEXT_SHARE = 0.2
const CONTEXT_MIN = 0.03
const CROP_MIN = 0.08

export function cropWindow(box: Box): Box {
  const grow = (start: number, size: number): [number, number] => {
    const margin = Math.max(size * CONTEXT_SHARE, CONTEXT_MIN)
    const span = Math.min(1, Math.max(size + 2 * margin, CROP_MIN))
    const from = Math.min(Math.max(start + size / 2 - span / 2, 0), 1 - span)
    return [from, span]
  }
  const [x, w] = grow(box.x, box.w)
  const [y, h] = grow(box.y, box.h)
  return { x, y, w, h }
}

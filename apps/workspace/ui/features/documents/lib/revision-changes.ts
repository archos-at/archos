import type { AnnotationView } from '@/lib/annotations/types'
import type {
  AnswerView,
  BulkBy,
  ComparisonReasonView,
  ComparisonView,
  RevisionChangesResponse,
} from '@/lib/drawing-reviews/changes-wire'

export type ChangesState = 'none' | 'pending' | 'aligned' | 'failed'

export function changesState(comparisons: readonly Pick<ComparisonView, 'state'>[]): ChangesState {
  if (comparisons.length === 0) return 'none'
  if (comparisons.some((row) => row.state === 'failed')) return 'failed'
  if (comparisons.some((row) => row.state === 'pending')) return 'pending'
  return 'aligned'
}

const isChange = (annotation: Pick<AnnotationView, 'kind'>): boolean => annotation.kind === 'change'

export function revisionChangeItems<T extends Pick<AnnotationView, 'kind' | 'change'>>(annotations: readonly T[], revision: number | null): T[] {
  return annotations.filter((annotation) => isChange(annotation) && (revision === null || annotation.change?.revision === revision))
}

const answered = (answer: AnswerView): boolean => answer.state === 'changed_here' || answer.state === 'drawn_elsewhere'

export interface ChangesHeader {
  changes: number
  toNote: number
  olderNumber: number | null
}

/** "8 changes since Revision 3 · 4 to note": every asked change the revision made, every unasked one, and what the reader still notes. */
export function changesHeader(
  annotations: readonly AnnotationView[],
  changes: Pick<RevisionChangesResponse, 'answers' | 'revision'>,
  personId: string | null
): ChangesHeader {
  const items = revisionChangeItems(annotations, changes.revision?.number ?? null)
  const toNote = items.filter((item) => !(item.notedBy ?? []).some((note) => note.personId === personId)).length
  return {
    changes: items.length + changes.answers.filter(answered).length,
    toNote,
    olderNumber: changes.revision?.olderNumber ?? null,
  }
}

export function touchedIds(annotations: readonly AnnotationView[], changes: Pick<RevisionChangesResponse, 'answers' | 'revision'>): Set<string> {
  const items = revisionChangeItems(annotations, changes.revision?.number ?? null)
  return new Set([...items.map((item) => item.id), ...changes.answers.map((answer) => answer.annotationId)])
}

/** The lens narrows a list to what the revision touched and counts the rest: it never hides open work from a count. */
export function lensSplit<T extends { id: string }>(marks: readonly T[], touched: ReadonlySet<string>): { inLens: T[]; also: T[] } {
  const inLens: T[] = []
  const also: T[] = []
  for (const mark of marks) (touched.has(mark.id) ? inLens : also).push(mark)
  return { inLens, also }
}

export type CarriedTone = 'quiet' | 'warning'

export interface CarriedMeta {
  key: string
  values: Record<string, string>
  tone: CarriedTone
  placeAgain: boolean
}

export function carriedMeta(
  annotation: Pick<AnnotationView, 'id' | 'doneBy' | 'doneByName'>,
  answers: readonly AnswerView[],
  state: ChangesState
): CarriedMeta | null {
  const done = Boolean(annotation.doneBy)
  if (state === 'failed') {
    return done ? { key: 'notChecked', values: { name: annotation.doneByName ?? '' }, tone: 'quiet', placeAgain: false } : null
  }
  const answer = answers.find((one) => one.annotationId === annotation.id)
  if (!answer) return null
  if (answer.state === 'drawn_elsewhere') return { key: 'drawnElsewhere', values: {}, tone: 'quiet', placeAgain: false }
  if (answer.state === 'not_found') return { key: 'notFound', values: {}, tone: 'warning', placeAgain: true }
  if (answer.state === 'changed_here') return { key: done ? 'doneChangedHere' : 'changedHere', values: {}, tone: 'quiet', placeAgain: false }
  return { key: done ? 'doneNoChange' : 'noChangeHere', values: {}, tone: done ? 'warning' : 'quiet', placeAgain: false }
}

export type ChangeKindLabel = 'fire_rating' | 'level' | 'dimension' | 'value' | 'moved' | 'drawing'

export function changeKindLabel(annotation: Pick<AnnotationView, 'change'>): ChangeKindLabel {
  const change = annotation.change
  if (change?.guard) return change.guard
  return change?.kind ?? 'drawing'
}

export interface ChangeGroup<T> {
  key: string
  area: string | null
  kind: ChangeKindLabel | null
  items: T[]
  guarded: number
}

export function groupChanges<T extends Pick<AnnotationView, 'change'>>(changes: readonly T[], by: BulkBy): ChangeGroup<T>[] {
  const groups = new Map<string, ChangeGroup<T>>()
  for (const change of changes) {
    const area = by === 'area' ? (change.change?.area ?? null) : null
    const kind = by === 'kind' ? changeKindLabel(change) : null
    const key = by === 'area' ? `area:${area ?? ''}` : `kind:${kind}`
    const group = groups.get(key) ?? { key, area, kind, items: [], guarded: 0 }
    group.items.push(change)
    if (change.change?.guard) group.guarded += 1
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => {
    if ((a.area === null) !== (b.area === null) && by === 'area') return a.area === null ? 1 : -1
    return b.items.length - a.items.length || (a.area ?? a.kind ?? '').localeCompare(b.area ?? b.kind ?? '', undefined, { numeric: true })
  })
}

const span = (labels: readonly string[]): string | null => {
  if (labels.length === 0) return null
  if (labels.length === 1) return labels[0]
  return `${labels[0]}–${labels[labels.length - 1]}`
}

export function axisSpan(labels: readonly string[]): { numbers: string | null; letters: string | null } {
  const numbers = labels.filter((label) => /^\d+$/.test(label)).sort((a, b) => Number(a) - Number(b))
  const letters = labels.filter((label) => /^[A-Z]$/.test(label)).sort()
  return { numbers: span(numbers), letters: span(letters) }
}

export interface ShiftDistance {
  value: number
  unit: 'cm' | 'm' | 'mm_paper'
}

/** How small a shift the comparison still sees, in the building where the scale is known, else on paper. */
export function detectsFrom(comparison: Pick<ComparisonView, 'detectsFromMm' | 'scale'>): ShiftDistance | null {
  if (comparison.detectsFromMm === null) return null
  if (!comparison.scale) return { value: comparison.detectsFromMm, unit: 'mm_paper' }
  const metres = (comparison.detectsFromMm * comparison.scale) / 1000
  return metres < 1 ? { value: Math.round(metres * 100), unit: 'cm' } : { value: Math.round(metres * 100) / 100, unit: 'm' }
}

export function failureReasons(comparisons: readonly Pick<ComparisonView, 'state' | 'reasons'>[]): ComparisonReasonView[] {
  const seen = new Set<string>()
  const out: ComparisonReasonView[] = []
  for (const row of comparisons) {
    if (row.state !== 'failed') continue
    for (const reason of row.reasons) {
      const key = `${reason.reason}:${reason.side ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(reason)
    }
  }
  return out
}

export const differencesOf = (comparisons: readonly Pick<ComparisonView, 'state' | 'differences' | 'leftOut'>[]) =>
  comparisons
    .filter((row) => row.state === 'aligned')
    .reduce((sum, row) => ({ differences: sum.differences + row.differences, leftOut: sum.leftOut + row.leftOut }), { differences: 0, leftOut: 0 })

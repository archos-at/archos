import type { AnnotationView } from '@/lib/annotations/types'
import type { ComparisonView, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import type { DocumentReviewResponse, ReviewPersonView } from '@/lib/drawing-reviews/wire'
import type { SheetRevision, SheetRevisionsResponse, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { ANNA, FILE, JAKOB, LENA, ME, base, pt, region } from './fixtures'
import { buildSheet } from './pdf-fixtures'

const json = (body: unknown) => Response.json(body)
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()

const person = (who: { userId: string; name: string }, role: ReviewPersonView['role'], label: string | null, external: boolean): ReviewPersonView => ({
  personId: who.userId,
  name: who.name,
  role,
  label,
  external,
  response: null,
  responseNote: null,
  respondedAt: null,
})

const ROUND: DocumentReviewResponse = {
  review: {
    id: 'round-4',
    documentId: FILE.id,
    revisionNumber: 4,
    dueOn: day(7).slice(0, 10),
    note: null,
    startedBy: ME.userId,
    startedAt: day(-2),
    closedAt: null,
    people: [person(ME, 'reviews', null, false), person(ANNA, 'drafts', null, false), person(JAKOB, 'responds', 'Structural', true), person(LENA, 'responds', 'MEP', true)],
  },
  previousVisitAt: day(-1),
}

const revision = (number: number, current: boolean, offset: number, changes: number): SheetRevision => ({
  versionId: `v${number}`,
  number,
  current,
  titleBlock: { code: String.fromCharCode(64 + number), issuedOn: day(offset).slice(0, 10) },
  uploadedBy: ANNA.userId,
  uploadedByName: ANNA.name,
  uploadedAt: day(offset),
  currentFrom: day(offset),
  note: null,
  review: current ? { id: 'round-4', dueOn: day(7).slice(0, 10), closedAt: null } : { id: `round-${number}`, dueOn: null, closedAt: day(offset + 5) },
  brought: { changes, correctionsDone: number > 1 ? 2 : 0 },
})

const REVISIONS: SheetRevisionsResponse = {
  documentId: FILE.id,
  revisions: [revision(4, true, -2, 3), revision(3, false, -16, 5), revision(2, false, -30, 4), revision(1, false, -44, 0)],
  nextCursor: null,
}

const olderRevision = (number: number): SheetRevision => REVISIONS.revisions.find((one) => one.number === number) ?? (REVISIONS.revisions[1] as SheetRevision)

const olderView = (number: number): SheetRevisionView => ({
  documentId: FILE.id,
  revision: olderRevision(number),
  currentNumber: 4,
  replacedAt: day(-2),
  asOf: olderRevision(number).uploadedAt,
  review: { ...(ROUND.review as NonNullable<DocumentReviewResponse['review']>), id: `round-${number}`, revisionNumber: number, closedAt: olderRevision(number).review?.closedAt ?? null },
  items: [
    { annotationId: 'ann-1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 },
    { annotationId: 'ann-2', number: 2, state: 'open', closedHow: null, closedInRevision: null },
  ],
})

const COMPARISON: ComparisonView = {
  id: 'cmp-1',
  page: 1,
  state: 'aligned',
  reasons: [],
  alignedBy: 'texts',
  pickedBy: null,
  matrix: [1, 0, 0, 1, 0, 0],
  anchors: 42,
  grid: ['1', '7', 'A', 'D'],
  maxDeviationMm: 1.2,
  detectsFromMm: 20,
  scale: 100,
  titleBlockExcluded: true,
  notCompared: ['hatching'],
  differences: 31,
  leftOut: 0,
  comparedAt: day(-2),
  olderDocumentId: FILE.id,
  olderVersionId: 'v3',
  olderPage: 1,
  declared: null,
}

const CHANGES: RevisionChangesResponse = {
  status: 'compared',
  askAgainInSeconds: null,
  unlisted: 0,
  pagesCut: false,
  comparisons: [COMPARISON],
  changes: [],
  answers: [
    { annotationId: 'ann-1', state: 'changed_here', placed: null },
    { annotationId: 'ann-5', state: 'changed_here', placed: null },
  ],
  revision: { number: 4, olderNumber: 3, uploadedBy: ANNA.userId, uploadedByName: ANNA.name, uploadedAt: day(-2) },
  bulkNotes: [],
}

const change = (number: number, at: { x: number; y: number }, facts: NonNullable<AnnotationView['change']>, title: string): AnnotationView =>
  ({
    ...base,
    id: `ann-change-${number}`,
    number,
    shape: 'point',
    ...at,
    kind: 'change',
    authorKind: 'agent',
    createdBy: 'agent',
    createdByName: null,
    body: '',
    title,
    change: facts,
    notedBy: [],
    sharedWith: ['*'],
    canDelete: false,
  }) as AnnotationView

export const CHANGE_ITEMS: AnnotationView[] = [
  change(23, pt(520, 150), { revision: 4, guard: null, kind: 'value', area: 'Room 4 window', before: '1.80 m', after: '2.10 m', beforeBox: null }, 'Room 4 window 2.10, was 1.80 m'),
  change(24, pt(300, 300), { revision: 4, guard: 'level', kind: 'value', area: 'Corridor', before: 'FFL +6.15', after: 'FFL +6.12', beforeBox: null }, 'Corridor FFL +6.12, was +6.15'),
  change(25, pt(420, 380), { revision: 4, guard: null, kind: 'moved', area: 'Bath', before: '3.9 m²', after: '3.6 m²', beforeBox: region(400, 360, 470, 420) }, 'Bath wall moved by 10 cm'),
]

/** `/dev/annotations?revisions`: the sheet in its fourth revision, its round, and what changed since the third. */
export function revisionRoute(url: string, method: string): Response | null {
  const doc = `/api/documents/${FILE.id}`
  if (url.includes(`${doc}/file?versionId=`)) return new Response(buildSheet(!url.endsWith('=v4')), { headers: { 'Content-Type': 'application/pdf' } })
  if (url.endsWith(`${doc}/review`) && method === 'GET') return json(ROUND)
  if (url.endsWith(`${doc}/review/visit`)) return json({ previousVisitAt: ROUND.previousVisitAt })
  if (url.endsWith(`${doc}/review/changes`)) return json(CHANGES)
  if (url.includes(`${doc}/revisions?`) || url.endsWith(`${doc}/revisions`)) return json(REVISIONS)
  const older = new RegExp(`${doc}/revisions/v(\\d)`).exec(url)
  if (older) return json(olderView(Number(older[1])))
  return null
}

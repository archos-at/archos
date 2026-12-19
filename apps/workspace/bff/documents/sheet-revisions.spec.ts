/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import type { ReviewRecord } from '@/lib/drawing-reviews/repository'
import type { RevisionItemRow, RevisionRow } from './sheet-revisions-repository'

const mocks = vi.hoisted(() => ({
  getAccessibleDocument: vi.fn(),
  listIssuedRevisions: vi.fn(),
  listRevisionItems: vi.fn(),
  listComparisons: vi.fn(),
  listReviews: vi.fn(),
  loadOrganizationDirectory: vi.fn(),
  currentTitleBlock: vi.fn(),
  uploadDocument: vi.fn(),
}))

vi.mock('./access', () => ({ getAccessibleDocument: mocks.getAccessibleDocument }))
vi.mock('./sheet-revisions-repository', () => ({
  listIssuedRevisions: mocks.listIssuedRevisions,
  listRevisionItems: mocks.listRevisionItems,
}))
vi.mock('@/lib/drawing-reviews/comparisons-repository', () => ({ listComparisons: mocks.listComparisons }))
vi.mock('@/lib/drawing-reviews/repository', () => ({ listReviews: mocks.listReviews }))
vi.mock('@/lib/drawing-reviews/service', () => ({ reviewView: (record: ReviewRecord) => ({ id: record.id, closedAt: record.closedAt?.toISOString() ?? null }) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: mocks.loadOrganizationDirectory }))
vi.mock('./shelf-upload', () => ({ uploadDocument: mocks.uploadDocument }))
vi.mock('./revision-title-block', () => ({
  currentTitleBlock: mocks.currentTitleBlock,
  stampedReading: (row: RevisionRow) => ({ code: row.titleBlockCode, issuedOn: row.titleBlockIssuedOn }),
}))

const { listSheetRevisions, readSheetRevision, uploadNextRevision } = await import('./sheet-revisions')

const session = { organizationId: 'org_1', userId: 'user_me' } as AuthorizedSession
const doc = { id: 'doc_1', scope: 'project', projectId: 'p1', folderId: 'f1', filename: 'A-102.pdf', publishedVersionId: 'v4' } as Document
const at = (day: string) => new Date(`${day}T10:00:00Z`)

const revision = (number: number, day: string, overrides: Partial<RevisionRow> = {}): RevisionRow => ({
  id: `v${number}`,
  versionNumber: number,
  state: number === 4 ? 'published' : 'superseded',
  createdBy: 'user_anna',
  createdAt: at(day),
  publishedAt: null,
  changeNote: null,
  contentHash: `h${number}`,
  titleBlockCode: String.fromCharCode(64 + number),
  titleBlockIssuedOn: day,
  ...overrides,
})

const ROWS = [
  revision(4, '2026-12-15'),
  revision(3, '2026-11-27', { changeNote: ' Stair door, room areas and bath shafts added ' }),
  revision(2, '2026-11-06', { titleBlockCode: null, titleBlockIssuedOn: null }),
  revision(1, '2026-10-16'),
]

const item = (overrides: Partial<RevisionItemRow> & Pick<RevisionItemRow, 'id' | 'number'>): RevisionItemRow =>
  ({ kind: 'defect', status: 'open', versionId: null, createdAt: at('2026-11-10'), closedAt: null, doneAt: null, ...overrides }) as RevisionItemRow

const ITEMS = [
  item({ id: 'a1', number: 1, versionId: 'v2', status: 'resolved', closedAt: at('2026-11-30'), doneAt: at('2026-11-28') }),
  item({ id: 'a2', number: 2, versionId: 'v2' }),
]

const comparison = (overrides: Partial<RevisionComparisonRow>): RevisionComparisonRow =>
  ({
    documentId: 'doc_1',
    olderDocumentId: 'doc_1',
    olderVersionId: 'v3',
    page: 1,
    state: 'aligned',
    differences: 0,
    leftOut: 0,
    createdAt: at('2026-12-15'),
    ...overrides,
  }) as RevisionComparisonRow

const round = (id: string, revisionNumber: number | null, overrides: Partial<ReviewRecord>): ReviewRecord =>
  ({ id, revisionNumber, dueOn: null, closedAt: null, startedAt: at('2026-11-10'), people: [], ...overrides }) as ReviewRecord

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getAccessibleDocument.mockResolvedValue(doc)
  mocks.listIssuedRevisions.mockResolvedValue(ROWS)
  mocks.listRevisionItems.mockResolvedValue(ITEMS)
  mocks.listComparisons.mockResolvedValue([comparison({ id: 'c4', versionId: 'v4', differences: 1 })])
  mocks.listReviews.mockResolvedValue([
    round('r4', 4, { dueOn: '2026-12-22', startedAt: at('2026-12-15') }),
    round('r3', 3, { dueOn: '2026-12-11', closedAt: at('2026-12-11'), startedAt: at('2026-11-28') }),
    round('r2', null, { closedAt: at('2026-11-20'), startedAt: at('2026-11-10') }),
  ])
  mocks.loadOrganizationDirectory.mockResolvedValue(new Map([['user_anna', { name: 'Anna Berger' }]]))
  mocks.currentTitleBlock.mockImplementation(async (_session, _doc, rows: RevisionRow[]) => ({ row: rows[0], reading: { code: 'D', issuedOn: '2026-12-15' } }))
})

describe('listSheetRevisions: the list’s facts', () => {
  it('lists the revisions newest first with issue, code, uploader, review and what each brought', async () => {
    const { documentId, revisions } = await listSheetRevisions(session, 'doc_1')
    expect(documentId).toBe('doc_1')
    expect(mocks.getAccessibleDocument).toHaveBeenCalledWith(session, 'doc_1', 'read')
    expect(revisions.map((entry) => [entry.number, entry.current, entry.titleBlock.code, entry.review?.id ?? null])).toEqual([
      [4, true, 'D', 'r4'],
      [3, false, 'C', 'r3'],
      [2, false, null, 'r2'],
      [1, false, 'A', null],
    ])
    const [fourth, third, second] = revisions
    expect(fourth).toMatchObject({ uploadedByName: 'Anna Berger', uploadedAt: '2026-12-15T10:00:00.000Z', review: { dueOn: '2026-12-22', closedAt: null }, brought: { changes: 1, correctionsDone: 0 } })
    expect(third).toMatchObject({ note: 'Stair door, room areas and bath shafts added', review: { closedAt: '2026-12-11T10:00:00.000Z' }, brought: { changes: 0, correctionsDone: 1 } })
    expect(second.titleBlock).toEqual({ code: null, issuedOn: null })
  })

  it('counts what a revision brought as the changes view counts it, from its newest comparison, whether or not items were written yet', async () => {
    mocks.listComparisons.mockResolvedValue([
      comparison({ id: 'c4-p1', versionId: 'v4', differences: 5, leftOut: 1 }),
      comparison({ id: 'c4-p2', versionId: 'v4', page: 2, differences: 2 }),
      comparison({ id: 'c4-p3', versionId: 'v4', page: 3, state: 'failed', differences: 0 }),
      comparison({ id: 'c4-before', versionId: 'v4', olderVersionId: 'v2', differences: 40, createdAt: at('2026-12-01') }),
      comparison({ id: 'c3', versionId: 'v3', olderVersionId: 'v2', differences: 3, createdAt: at('2026-11-27') }),
    ])
    const { revisions } = await listSheetRevisions(session, 'doc_1')
    expect(revisions.map((entry) => entry.brought.changes)).toEqual([7, 3, 0, 0])
  })

  it('says when each became current: published, else uploaded', async () => {
    const published = at('2026-12-18')
    mocks.listIssuedRevisions.mockResolvedValue(ROWS.map((row) => (row.id === 'v4' ? { ...row, publishedAt: published } : row)))
    const { revisions } = await listSheetRevisions(session, 'doc_1')
    expect(revisions[0]).toMatchObject({ uploadedAt: '2026-12-15T10:00:00.000Z', currentFrom: published.toISOString() })
    expect(revisions[1]?.currentFrom).toBe(revisions[1]?.uploadedAt)
  })

  it('pages the list for the agent', async () => {
    const first = await listSheetRevisions(session, 'doc_1', { limit: 3 })
    expect(first.revisions.map((entry) => entry.number)).toEqual([4, 3, 2])
    const rest = await listSheetRevisions(session, 'doc_1', { limit: 3, cursor: first.nextCursor ?? undefined })
    expect([rest.revisions.map((entry) => entry.number), rest.nextCursor]).toEqual([[1], null])
  })
})

describe('readSheetRevision: an older revision as it stood', () => {
  it('gives its review read-only and its items as they stood once the next revision dealt with them', async () => {
    const view = await readSheetRevision(session, 'doc_1', 'v2')
    expect(view.revision.number).toBe(2)
    expect(view.currentNumber).toBe(4)
    expect(view.replacedAt).toBe('2026-11-27T10:00:00.000Z')
    expect(view.asOf).toBe('2026-12-15T10:00:00.000Z')
    expect(view.review).toEqual({ id: 'r2', closedAt: '2026-11-20T10:00:00.000Z' })
    expect(view.items).toEqual([
      { annotationId: 'a1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 },
      { annotationId: 'a2', number: 2, state: 'open', closedHow: null, closedInRevision: null },
    ])
  })

  it('refuses a revision the sheet does not have', async () => {
    await expect(readSheetRevision(session, 'doc_1', 'v9')).rejects.toThrow('Revision not found')
  })
})

describe('uploadNextRevision', () => {
  it('lands the file on this sheet as its next version, under the sheet’s name, and says which revision it became', async () => {
    mocks.uploadDocument.mockResolvedValue({ unchanged: false })
    const request = new Request('http://localhost/api/documents/doc_1/revisions', { method: 'POST' })
    const uploaded = await uploadNextRevision(session, 'doc_1', new File(['%PDF'], 'scan 12.pdf', { type: 'application/pdf' }), 'warn', request)
    expect(mocks.getAccessibleDocument).toHaveBeenCalledWith(session, 'doc_1', 'write')
    const [, input] = mocks.uploadDocument.mock.calls[0]
    expect(input).toMatchObject({ projectId: 'p1', folderId: 'f1', onConflict: { replaces: 'doc_1' }, olderRevision: 'warn' })
    expect(input.file.name).toBe('A-102.pdf')
    expect(uploaded).toMatchObject({ documentId: 'doc_1', unchanged: false, revision: { number: 4, current: true } })
  })
})

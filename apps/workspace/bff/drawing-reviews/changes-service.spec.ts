import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/annotations/annotation-access', () => ({ requireWritableDocument: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/version-repository', () => ({ findDocumentVersion: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('./comparisons-repository', () => ({ listComparisons: vi.fn(), pickComparisonPoints: vi.fn(), releasePickedPages: vi.fn() }))
vi.mock('./repository', () => ({ listBulkNotes: vi.fn(async () => []) }))
vi.mock('./service', () => ({ bulkNoteView: vi.fn() }))
vi.mock('./changes-queue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./changes-queue')>()),
  queueRevisionChanges: vi.fn(async () => true),
}))

import { ConflictError } from '@/lib/api/errors'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import { queueRevisionChanges, revisionChangesJobId } from './changes-queue'
import { alignByPoints, answersOf, currentComparisons } from './changes-service'
import { listComparisons, pickComparisonPoints, releasePickedPages } from './comparisons-repository'

const SESSION = { userId: 'anna', organizationId: 'org-1', email: 'anna@office.test' } as AuthorizedSession

const row = (overrides: Partial<RevisionComparisonRow>): RevisionComparisonRow =>
  ({
    id: 'cmp',
    documentId: 'doc-a',
    versionId: 'v4',
    olderDocumentId: 'doc-a',
    olderVersionId: 'v3',
    page: 1,
    state: 'aligned',
    answers: [],
    createdAt: new Date('2026-12-15T10:00:00Z'),
    ...overrides,
  }) as RevisionComparisonRow

describe('currentComparisons', () => {
  it('is every page of the newest pair laid on the sheet as it is now', () => {
    const rows = [
      row({ id: 'old', versionId: 'v3', olderVersionId: 'v2', createdAt: new Date('2026-12-01T00:00:00Z') }),
      row({ id: 'p2', page: 2 }),
      row({ id: 'p1', page: 1 }),
      row({ id: 'other', olderDocumentId: 'doc-x', olderVersionId: null, createdAt: new Date('2026-12-14T00:00:00Z') }),
    ]
    expect(currentComparisons(rows, 'v4').map((one) => one.id)).toEqual(['p1', 'p2'])
  })

  it('is nothing before the sheet was compared at all', () => {
    expect(currentComparisons([row({ versionId: 'v3' })], 'v4')).toEqual([])
  })
})

describe('answersOf', () => {
  it('says nothing for a page that did not align: its annotations stay "not checked"', () => {
    const answer = { annotationId: 'ann-11', state: 'changed_here' as const, placed: null }
    expect(answersOf([row({ answers: [answer] }), row({ state: 'failed', answers: [{ ...answer, annotationId: 'ann-12' }] })])).toEqual([answer])
  })
})

describe('alignByPoints', () => {
  const points = { page: 1, older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] } as const

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireWritableDocument).mockResolvedValue({ id: 'doc-a', publishedVersionId: 'v4' } as Document)
  })

  it('keeps the points and runs the comparison again, as a new run', async () => {
    vi.mocked(listComparisons).mockResolvedValue([row({ id: 'cmp-1', state: 'failed' })])
    vi.mocked(pickComparisonPoints).mockResolvedValue(row({ id: 'cmp-1', state: 'pending' }))

    expect(await alignByPoints(SESSION, 'doc-a', points)).toEqual({ queued: true })

    expect(pickComparisonPoints).toHaveBeenCalledWith({
      organizationId: 'org-1',
      comparisonId: 'cmp-1',
      points: { older: points.older, newer: points.newer },
      pointsBy: 'anna',
    })
    const job = vi.mocked(queueRevisionChanges).mock.calls[0][0]
    const pair = { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3' }
    expect(job.payload).toEqual({ ...pair, actor: { userId: 'anna', email: 'anna@office.test' }, pages: [1] })
    expect(job.jobId).not.toBe(revisionChangesJobId(pair))
    expect(releasePickedPages).not.toHaveBeenCalled()
  })

  it('hands the page back for points when the same points were tried on it already', async () => {
    vi.mocked(listComparisons).mockResolvedValue([row({ id: 'cmp-1', state: 'failed' })])
    vi.mocked(pickComparisonPoints).mockResolvedValue(row({ id: 'cmp-1', state: 'pending' }))
    vi.mocked(queueRevisionChanges).mockResolvedValueOnce(false)

    await expect(alignByPoints(SESSION, 'doc-a', points)).rejects.toBeInstanceOf(ConflictError)

    const pair = { organizationId: 'org-1', documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3' }
    expect(releasePickedPages).toHaveBeenCalledWith(pair, [1])
  })

  it('hands the page back for points when the run could not be queued', async () => {
    vi.mocked(listComparisons).mockResolvedValue([row({ id: 'cmp-1', state: 'failed' })])
    vi.mocked(pickComparisonPoints).mockResolvedValue(row({ id: 'cmp-1', state: 'pending' }))
    vi.mocked(queueRevisionChanges).mockRejectedValueOnce(new Error('the queue is down'))

    await expect(alignByPoints(SESSION, 'doc-a', points)).rejects.toThrow('the queue is down')
    expect(releasePickedPages).toHaveBeenCalledOnce()
  })

  it('refuses a page that aligned: points never move a comparison that holds', async () => {
    vi.mocked(listComparisons).mockResolvedValue([row({ id: 'cmp-1', state: 'aligned' })])

    await expect(alignByPoints(SESSION, 'doc-a', points)).rejects.toBeInstanceOf(ConflictError)
    expect(pickComparisonPoints).not.toHaveBeenCalled()
  })

  it('refuses a point outside the page', async () => {
    await expect(alignByPoints(SESSION, 'doc-a', { ...points, newer: [[2, 0.1], [0.92, 0.8]] })).rejects.toThrow()
  })
})

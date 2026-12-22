// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/annotations/annotation-access', () => ({ requireWritableDocument: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findDocumentVersion: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/jobs-queue/repository', () => ({ findOpenJobId: vi.fn(async () => null), insertJobIfAbsent: vi.fn(async () => true) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_tenant: unknown, run: () => unknown) => run() }))
vi.mock('./comparisons-repository', () => ({ MAX_COMPARISONS_READ: 2, listComparisons: vi.fn(), pickComparisonPoints: vi.fn(), releasePickedPages: vi.fn() }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({})) }))
vi.mock('./repository', () => ({ listBulkNotes: vi.fn(async () => []) }))
vi.mock('./revision-changes-repository', () => ({ listChanges: vi.fn(async () => []) }))
vi.mock('./service', () => ({ bulkNoteView: vi.fn() }))
vi.mock('./changes-queue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./changes-queue')>()),
  queueRevisionChanges: vi.fn(async () => true),
}))

import { ConflictError } from '@/lib/api/errors'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionChangeRow } from '@/lib/db/schema/revision-changes'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import type { ChangeView } from './changes-wire'
import { queueRevisionChanges, revisionChangesJobId } from './changes-queue'
import { getAccessibleDocument } from '@/lib/documents/access'
import { FILING_CHOICE_METADATA_KEY } from '@/lib/documents/filing-choice'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { findOpenJobId } from '@/lib/jobs-queue/repository'
import { BFF_JOB_PRIORITY } from '@/lib/jobs-queue/types'
import { alignByPoints, answersOf, changesOf, compareAgain, comparisonStatus, readRevisionChanges, unlistedOf } from './changes-service'
import { currentComparisons } from './current-comparisons'
import { listComparisons, pickComparisonPoints, releasePickedPages } from './comparisons-repository'
import { listChanges } from './revision-changes-repository'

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
    reasons: [],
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

describe('changesOf', () => {
  const change = (overrides: Partial<RevisionChangeRow>): RevisionChangeRow =>
    ({
      id: 'chg',
      comparisonId: 'p1',
      foundAt: 0,
      kind: 'changed',
      guard: null,
      area: 'Bad',
      words: 'Bad: 0,90, war 0,80',
      wordsBy: 'rule',
      newerBox: { x: 0.2, y: 0.3, w: 0.01, h: 0.01 },
      olderBox: { x: 0.2, y: 0.3, w: 0.01, h: 0.01 },
      figures: [{ kind: 'changed', before: '0,80', after: '0,90' }],
      move: null,
      inkBefore: [[2000, 3000, 2100, 3000]],
      annotationId: null,
      ...overrides,
    }) as RevisionChangeRow

  it('lists the changes of the pages that aligned, by page and reading order, each with both boxes and the older ink', async () => {
    vi.mocked(listChanges).mockResolvedValueOnce([
      change({ id: 'b', comparisonId: 'p2', foundAt: 0 }),
      change({ id: 'a2', foundAt: 1, kind: 'moved', move: { shift_mm: { x: 11, y: 0 }, shift_m: null, scale: null } }),
      change({ id: 'a1', foundAt: 0 }),
    ])
    const rows = [row({ id: 'p1', page: 1, olderPage: 1 }), row({ id: 'p2', page: 2, olderPage: 3 }), row({ id: 'p3', page: 3, state: 'failed' })]

    const changes = await changesOf('org-1', rows)

    expect(vi.mocked(listChanges).mock.calls[0]).toEqual(['org-1', ['p1', 'p2']])
    expect(changes.map((one) => [one.id, one.page, one.olderPage])).toEqual([
      ['a1', 1, 1],
      ['a2', 1, 1],
      ['b', 2, 3],
    ])
    expect(changes[1].shiftMm).toEqual({ x: 11, y: 0 })
    expect(changes[0].inkBefore).toEqual([[2000, 3000, 2100, 3000]])
  })
})

describe('readRevisionChanges: whether the answer is still coming', () => {
  const sheet = (overrides: Partial<Document> = {}) => ({ id: 'doc-a', publishedVersionId: 'v4', status: 'completed', ...overrides }) as Document

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listComparisons).mockResolvedValue([])
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: 'v4', versionNumber: 2, createdAt: new Date('2026-12-15T09:00:00Z') } as never)
  })

  it('says the new revision is being compared, and when to ask again, while its comparison is queued', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet())
    vi.mocked(findOpenJobId).mockResolvedValueOnce('job-1')

    const answer = await readRevisionChanges(SESSION, 'doc-a')

    expect(answer).toMatchObject({ status: 'comparing', askAgainInSeconds: 30, comparisons: [], changes: [] })
    expect(findOpenJobId).toHaveBeenCalledWith({ kind: 'revision_changes', organizationId: 'org-1', matching: { documentId: 'doc-a', versionId: 'v4' } })
  })

  it('says the new revision is still being read before its comparison is even queued', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet({ status: 'processing' }))

    await expect(readRevisionChanges(SESSION, 'doc-a')).resolves.toMatchObject({ status: 'reading', askAgainInSeconds: 60 })
  })

  it('says there is nothing to compare for a first revision', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet({ status: 'processing' }))
    vi.mocked(findDocumentVersion).mockResolvedValueOnce({ id: 'v4', versionNumber: 1 } as never)

    await expect(readRevisionChanges(SESSION, 'doc-a')).resolves.toMatchObject({ status: 'none', askAgainInSeconds: null })
  })

  it('says a drawing filed as a new revision of another document is being read for its comparison', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet({ status: 'processing', contentHash: 'h', metadata: { ingestContentHash: 'h', [FILING_CHOICE_METADATA_KEY]: { revisionOfId: '5f3bd2f9-246f-425b-aa20-cb1176a6cd28' } } }))
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: 'v4', versionNumber: 1 } as never)

    await expect(readRevisionChanges(SESSION, 'doc-a')).resolves.toMatchObject({ status: 'reading' })
  })

  it('says so when it lists fewer pages than were compared', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet())
    vi.mocked(listComparisons).mockResolvedValue([row({ page: 1, differences: 0, leftOut: 0 }), row({ page: 2, differences: 0, leftOut: 0 })])
    await expect(readRevisionChanges(SESSION, 'doc-a')).resolves.toMatchObject({ pagesCut: true })
  })

  it('says compared once the comparison is kept', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(sheet())
    vi.mocked(listComparisons).mockResolvedValue([row({ id: 'p1', differences: 0, leftOut: 0 })])

    await expect(readRevisionChanges(SESSION, 'doc-a')).resolves.toMatchObject({ status: 'compared', askAgainInSeconds: null, unlisted: 0 })
  })
})

describe('comparisonStatus', () => {
  it('reports a running comparison over the one kept, and reading only before any', () => {
    expect(comparisonStatus({ compared: true, comparing: true, reading: false })).toBe('comparing')
    expect(comparisonStatus({ compared: true, comparing: false, reading: true })).toBe('compared')
    expect(comparisonStatus({ compared: false, comparing: false, reading: true })).toBe('reading')
    expect(comparisonStatus({ compared: false, comparing: false, reading: false })).toBe('none')
  })
})

describe('unlistedOf', () => {
  it('counts the differences an aligned page found that neither `changes` nor `leftOut` carries: a comparison from before changes were listed', () => {
    const listed = { comparisonId: 'p1' } as ChangeView
    const rows = [
      row({ id: 'p1', differences: 3, leftOut: 1 }),
      row({ id: 'p2', page: 2, differences: 2, leftOut: 0 }),
      row({ id: 'p3', page: 3, state: 'failed', differences: 0, leftOut: 0 }),
    ]
    expect(unlistedOf(rows, [listed])).toBe(1 + 2)
    expect(unlistedOf([row({ id: 'p1', differences: 1, leftOut: 0 })], [listed])).toBe(0)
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

describe('compareAgain', () => {
  const broke = row({ state: 'failed', reasons: [{ reason: 'interrupted', side: null, count: null }] })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireWritableDocument).mockResolvedValue({ id: 'doc-a', publishedVersionId: 'v4' } as Document)
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: 'v4', versionNumber: 1 } as never)
  })

  it('runs a comparison that broke off again, on the same pair and before the uploads', async () => {
    vi.mocked(listComparisons).mockResolvedValue([broke])
    expect(await compareAgain(SESSION, 'doc-a')).toEqual({ queued: true })
    const job = vi.mocked(queueRevisionChanges).mock.calls[0]![0]
    expect(job.payload).toMatchObject({ documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3' })
    expect(job.priority).toBe(BFF_JOB_PRIORITY.interactive)
  })

  it('finds the earlier revision itself when no comparison ever came', async () => {
    vi.mocked(listComparisons).mockResolvedValue([])
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map([['doc-a', { supersedes: [{ id: 'doc-x', filename: 'x.pdf' }] }]]) as never)
    await compareAgain(SESSION, 'doc-a')
    expect(vi.mocked(queueRevisionChanges).mock.calls[0]![0].payload).toMatchObject({ olderDocumentId: 'doc-x' })
  })

  it('refuses a comparison that ended with an answer, and a drawing with nothing before it', async () => {
    vi.mocked(listComparisons).mockResolvedValue([row({})])
    await expect(compareAgain(SESSION, 'doc-a')).rejects.toBeInstanceOf(ConflictError)
    vi.mocked(listComparisons).mockResolvedValue([])
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map())
    await expect(compareAgain(SESSION, 'doc-a')).rejects.toBeInstanceOf(ConflictError)
    expect(queueRevisionChanges).not.toHaveBeenCalled()
  })
})

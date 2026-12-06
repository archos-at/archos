import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/documents/version-repository', () => ({
  findDocumentVersion: vi.fn(),
  findPreviousVersion: vi.fn(),
  findPublishedVersion: vi.fn(),
}))
vi.mock('@/lib/documents/document-reader', () => ({ SCREENED_ONLY: { kind: 'screened-only' }, versionBytesPassedScreening: () => true }))
vi.mock('@/lib/documents/stored-copy', () => ({ storedFileOf: vi.fn(async () => new Blob(['%PDF'])) }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({ kind: 'shelf' })) }))
vi.mock('@/lib/user-preferences/person-locale', () => ({ personLocale: vi.fn(async () => 'en') }))
vi.mock('@/lib/annotations/annotation-access', () => ({ AGENT: { kind: 'agent' } }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn() }))
vi.mock('@/lib/annotations/repository', () => ({
  AnnotationLimitReachedError: class extends Error {},
  insertDocumentAnnotations: vi.fn(),
  listDocumentAnnotations: vi.fn(),
}))
vi.mock('@/lib/annotations/sheet-number-floor', () => ({ sheetNumberFloor: vi.fn() }))
vi.mock('./comparisons-repository', () => ({ listPairComparisons: vi.fn(), releasePickedPages: vi.fn(), saveComparison: vi.fn(), writtenFindings: vi.fn() }))
vi.mock('./revision-items-backend', () => ({
  revisionItemsOf: vi.fn(),
  askedMarkOf: (mark: { id: string; page: number }) => ({ id: mark.id, page: mark.page, x: 0, y: 0, w: 0, h: 0, text: '' }),
}))

import { announce } from '@/lib/annotations/annotation-events'
import { insertDocumentAnnotations, listDocumentAnnotations, type AnnotationRecord } from '@/lib/annotations/repository'
import { sheetNumberFloor } from '@/lib/annotations/sheet-number-floor'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { findDocumentVersion, findPreviousVersion, findPublishedVersion } from '@/lib/documents/version-repository'
import { askedOf, compareRevisions, runRevisionChanges } from './changes-job'
import { listPairComparisons, releasePickedPages, saveComparison, writtenFindings } from './comparisons-repository'
import { revisionItemsOf, type BackendChange, type BackendPage } from './revision-items-backend'

const SESSION = { userId: 'anna', organizationId: 'org-1', email: 'anna@office.test' } as AuthorizedSession
const doc = (id: string, contentType = 'application/pdf') => ({ id, filename: `${id}.pdf`, contentType, publishedVersionId: `${id}-v1` }) as Document
const version = (id: string, documentId: string, versionNumber: number) =>
  ({ id, documentId, versionNumber, contentType: 'application/pdf', storageKey: id, storageBucket: null, createdBy: 'anna' }) as unknown as DocumentVersion

const change = (overrides: Partial<BackendChange> = {}): BackendChange => ({
  page: 1,
  x: 0.2,
  y: 0.3,
  w: 0.05,
  h: 0.04,
  label: 'lines changed',
  before_box: { x: 0.2, y: 0.3, w: 0.05, h: 0.04 },
  change: { figures: [{ kind: 'changed', before: '1.80 m', after: '2.10 m' }], more_figures: 0, lines: null, markup: null },
  area: 'Unit 4',
  guard: null,
  move: null,
  ...overrides,
})

const alignedPage = (changes: BackendChange[]): BackendPage => ({
  page: 1,
  state: 'aligned',
  reasons: [],
  alignment: {
    by: 'texts',
    matrix: [1, 0, 0, 1, 0, 0],
    anchors: 11,
    grid: ['1', '7', 'A', 'D'],
    max_deviation_mm: 0.4,
    detects_from_mm: 1,
    scale: 100,
    title_block_excluded: true,
    not_compared: ['line_weight', 'colour', 'images'],
  },
  differences: changes.length + 1,
  more: 0,
  changes,
  answers: [],
})

const savedRow = (state: 'aligned' | 'failed') => ({ id: 'cmp-1', state }) as RevisionComparisonRow

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(SESSION)
  vi.mocked(listPairComparisons).mockResolvedValue([])
  vi.mocked(writtenFindings).mockResolvedValue(new Set())
  vi.mocked(listDocumentAnnotations).mockResolvedValue([])
  vi.mocked(insertDocumentAnnotations).mockImplementation(async (input) => input.marks.map((_, index) => ({ id: `ann-${index}` })) as never)
  vi.mocked(sheetNumberFloor).mockResolvedValue(24)
})

describe('a replacing file laid on the one it replaces', () => {
  const payload = {
    documentId: 'doc-b',
    versionId: 'doc-b-v1',
    olderDocumentId: 'doc-a',
    olderVersionId: null,
    actor: { userId: 'anna', email: null },
  }

  beforeEach(() => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc(id))
    vi.mocked(findDocumentVersion).mockResolvedValue(version('doc-b-v1', 'doc-b', 1))
    vi.mocked(findPublishedVersion).mockResolvedValue(version('doc-a-v1', 'doc-a', 1))
    vi.mocked(loadRevisionLinks).mockResolvedValue(
      new Map([['doc-b', { supersededBy: null, supersedes: [{ id: 'doc-a', filename: 'doc-a.pdf' }], suggestion: null, changeSummary: null, history: [{ id: 'doc-0', filename: 'doc-0.pdf', createdAt: null, changeSummary: null }] }]])
    )
    vi.mocked(saveComparison).mockResolvedValue(savedRow('aligned'))
  })

  it('writes each difference nobody asked for as a change, numbered after the highest number of the sheet’s earlier files', async () => {
    vi.mocked(revisionItemsOf).mockResolvedValue([alignedPage([change(), change({ x: 0.6, area: 'Corridor', guard: 'level', change: { figures: [{ kind: 'changed', before: '+6.15', after: '+6.12' }], more_figures: 0, lines: null, markup: null } })])])

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toEqual({ status: 'compared', pages: 1, failed: 0, written: 2 })
    expect(sheetNumberFloor).toHaveBeenCalledWith('org-1', ['doc-a', 'doc-0'])
    const input = vi.mocked(insertDocumentAnnotations).mock.calls[0][0]
    expect(input).toMatchObject({ documentId: 'doc-b', versionId: 'doc-b-v1', authorKind: 'agent', createdBy: 'anna', numberFloor: 24 })
    expect(input.marks.map((mark) => [mark.kind, mark.foundIn, mark.foundAt, mark.title])).toEqual([
      ['change', 'cmp-1', 0, 'Unit 4 2.10 m, was 1.80 m'],
      ['change', 'cmp-1', 1, 'Corridor +6.12, was +6.15'],
    ])
    expect(input.marks[1].change).toEqual({ revision: 3, guard: 'level', kind: 'value', area: 'Corridor', before: '+6.15', after: '+6.12', beforeBox: null })
    expect(input.marks.every((mark) => mark.sharedWith?.includes('*'))).toBe(true)
    expect(announce).toHaveBeenCalledWith(SESSION, 'doc-b', ['ann-0', 'ann-1'], 'created', { kind: 'agent' })
  })

  it('writes no difference twice when the comparison runs again', async () => {
    vi.mocked(revisionItemsOf).mockResolvedValue([alignedPage([change(), change({ x: 0.6 })])])
    vi.mocked(writtenFindings).mockResolvedValue(new Set([0, 1]))

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toMatchObject({ written: 0 })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  it('writes nothing when the page could not be aligned, and keeps why', async () => {
    vi.mocked(saveComparison).mockResolvedValue(savedRow('failed'))
    vi.mocked(revisionItemsOf).mockResolvedValue([
      {
        ...alignedPage([]),
        state: 'failed',
        alignment: null,
        reasons: [
          { reason: 'axes_unread', side: 'newer', count: null },
          { reason: 'page_size', side: null, count: null },
        ],
      },
    ])

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toEqual({ status: 'compared', pages: 1, failed: 1, written: 0 })
    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({
      state: 'failed',
      answers: [],
      reasons: [
        { reason: 'axes_unread', side: 'newer', count: null },
        { reason: 'page_size', side: null, count: null },
      ],
    })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('sends the points a person picked on a page that did not align', async () => {
    vi.mocked(listPairComparisons).mockResolvedValue([
      { page: 1, points: { older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] } } as RevisionComparisonRow,
    ])
    vi.mocked(revisionItemsOf).mockResolvedValue([alignedPage([])])

    await compareRevisions('org-1', payload)

    expect(vi.mocked(revisionItemsOf).mock.calls[0][0].picked).toEqual([
      { page: 1, older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] },
    ])
  })

  it('records a file that is no PDF as not compared, and sends nothing', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc(id, id === 'doc-a' ? 'image/png' : 'application/pdf'))
    vi.mocked(findPublishedVersion).mockResolvedValue({ ...version('doc-a-v1', 'doc-a', 1), contentType: null } as DocumentVersion)

    await compareRevisions('org-1', payload)

    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({ state: 'failed', reasons: [{ reason: 'not_a_drawing' }] })
    expect(revisionItemsOf).not.toHaveBeenCalled()
  })
})

describe('a new version of the same file', () => {
  it('is laid on the version before it, and asks about the open items placed on that one', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc('doc-a'))
    vi.mocked(findDocumentVersion).mockResolvedValue(version('v4', 'doc-a', 4))
    vi.mocked(findPreviousVersion).mockResolvedValue(version('v3', 'doc-a', 3))
    vi.mocked(saveComparison).mockResolvedValue(savedRow('aligned'))
    const asked = { id: 'ann-11', kind: 'defect', status: 'open', shape: 'pin', versionId: 'v3', page: 1 } as unknown as AnnotationRecord
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      asked,
      { ...asked, id: 'ann-24', kind: 'change' },
      { ...asked, id: 'ann-30', versionId: 'v4' },
      { ...asked, id: 'ann-2', status: 'resolved' },
    ] as AnnotationRecord[])
    vi.mocked(revisionItemsOf).mockResolvedValue([{ ...alignedPage([]), answers: [{ id: 'ann-11', state: 'changed_here', placed: { page: 1, x: 0.1, y: 0.1, w: 0, h: 0 } }] }])

    await compareRevisions('org-1', { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: null, actor: { userId: 'anna', email: null } })

    expect(findPreviousVersion).toHaveBeenCalledWith('doc-a', 'org-1', 4)
    expect(vi.mocked(revisionItemsOf).mock.calls[0][0].marks.map((mark) => mark.id)).toEqual(['ann-11'])
    expect(vi.mocked(saveComparison).mock.calls[0]).toEqual([
      { organizationId: 'org-1', documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3' },
      1,
      4,
      expect.objectContaining({ answers: [{ annotationId: 'ann-11', state: 'changed_here', placed: { page: 1, x: 0.1, y: 0.1, w: 0, h: 0 } }] }),
    ])
  })
})

describe('a run for the points a person picked on one page', () => {
  const pair = { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3' }
  const payload = { ...pair, actor: { userId: 'anna', email: null }, pages: [2] }

  beforeEach(() => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc('doc-a'))
    vi.mocked(findDocumentVersion).mockImplementation(async (id) => (id === 'v4' ? version('v4', 'doc-a', 4) : version('v3', 'doc-a', 3)))
    vi.mocked(saveComparison).mockResolvedValue(savedRow('aligned'))
  })

  it('compares that page alone: a page that aligned before keeps its changes as they are', async () => {
    vi.mocked(revisionItemsOf).mockResolvedValue([alignedPage([change()]), { ...alignedPage([change({ page: 2 })]), page: 2 }])

    expect(await compareRevisions('org-1', payload)).toEqual({ status: 'compared', pages: 1, failed: 0, written: 1 })
    expect(vi.mocked(saveComparison).mock.calls.map((call) => call[1])).toEqual([2])
  })

  it('hands the page back for points when the run is skipped', async () => {
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)

    await runRevisionChanges('org-1', payload, { last: false })

    expect(releasePickedPages).toHaveBeenCalledWith({ organizationId: 'org-1', ...pair }, [2])
  })

  it('keeps the page waiting while a failed run is tried again, and hands it back after the last try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(revisionItemsOf).mockRejectedValue(new Error('the backend is down'))

    await expect(runRevisionChanges('org-1', payload, { last: false })).rejects.toThrow('the backend is down')
    expect(releasePickedPages).not.toHaveBeenCalled()

    await runRevisionChanges('org-1', payload, { last: true })
    expect(releasePickedPages).toHaveBeenCalledWith({ organizationId: 'org-1', ...pair }, [2])
  })

  it('hands back no page after a run nobody picked points for', async () => {
    vi.mocked(revisionItemsOf).mockResolvedValue([alignedPage([])])

    await runRevisionChanges('org-1', { ...pair, actor: { userId: 'anna', email: null } }, { last: true })

    expect(releasePickedPages).not.toHaveBeenCalled()
  })
})

describe('askedOf', () => {
  it('keeps the open items, never a change, a closed one or one already on the new version', () => {
    const base = { kind: 'question', status: 'open', shape: 'pin', versionId: 'v1' } as unknown as AnnotationRecord
    const marks = [
      { ...base, id: 'a' },
      { ...base, id: 'b', kind: 'change' },
      { ...base, id: 'c', status: 'dismissed' },
      { ...base, id: 'd', versionId: 'v2' },
      { ...base, id: 'e', shape: 'line' },
    ] as AnnotationRecord[]
    expect(askedOf(marks, 'v2').map((mark) => mark.id)).toEqual(['a'])
  })
})

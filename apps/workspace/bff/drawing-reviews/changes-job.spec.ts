// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/documents/version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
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
vi.mock('@/lib/annotations/carry-on-arrival', () => ({ carryOnArrival: vi.fn(async () => []) }))
vi.mock('@/lib/documents/revision-told', () => ({ tellNewRevision: vi.fn(async () => 0) }))
vi.mock('./comparisons-repository', () => ({ dropInterrupted: vi.fn(), keepInterrupted: vi.fn(), listPairComparisons: vi.fn(), releasePickedPages: vi.fn(), saveComparison: vi.fn(), writtenFindings: vi.fn() }))
vi.mock('./revision-changes-backend', () => ({
  revisionChangesOf: vi.fn(),
  askedMarkOf: (mark: { id: string; page: number }) => ({ id: mark.id, page: mark.page, x: 0, y: 0, w: 0, h: 0, text: '' }),
}))
vi.mock('./revision-changes-repository', () => ({ saveChanges: vi.fn(async () => 0) }))

import { announce } from '@/lib/annotations/annotation-events'
import { carryOnArrival } from '@/lib/annotations/carry-on-arrival'
import { tellNewRevision } from '@/lib/documents/revision-told'
import { insertDocumentAnnotations, listDocumentAnnotations, type AnnotationRecord } from '@/lib/annotations/repository'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { findDocumentVersion, findPreviousVersion, findPublishedVersion } from '@/lib/documents/version-repository'
import { askedOf, compareRevisions, foundIn, runRevisionChanges } from './changes-job'
import { dropInterrupted, keepInterrupted, listPairComparisons, releasePickedPages, saveComparison, writtenFindings } from './comparisons-repository'
import { revisionChangesOf, type Compared, type EngineChange, type EnginePage } from './revision-changes-backend'
import { saveChanges } from './revision-changes-repository'

const SESSION = { userId: 'anna', organizationId: 'org-1', email: 'anna@office.test' } as AuthorizedSession
const doc = (id: string, contentType = 'application/pdf') => ({ id, filename: `${id}.pdf`, contentType, publishedVersionId: `${id}-v1` }) as Document
const version = (id: string, documentId: string, versionNumber: number) =>
  ({ id, documentId, versionNumber, contentType: 'application/pdf', fileId: id, createdBy: 'anna' }) as unknown as DocumentVersion

const change = (overrides: Partial<EngineChange> = {}): EngineChange => ({
  found_at: 0,
  kind: 'changed',
  newer_box: { x: 0.2, y: 0.3, w: 0.05, h: 0.04 },
  older_box: { x: 0.2, y: 0.3, w: 0.05, h: 0.04 },
  figures: [{ kind: 'changed', before: '1.80 m', after: '2.10 m' }],
  lines: null,
  guard: null,
  area: 'Unit 4',
  move: null,
  markup: null,
  ink_before: [[2000, 3000, 2500, 3000]],
  ...overrides,
})

const alignedPage = (changes: EngineChange[], page = 1): EnginePage => ({
  older_page: page,
  newer_page: page,
  paired_by: 'number',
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
  changes,
  declared: null,
  answers: [],
  more: 0,
})

const compared = (pages: EnginePage[], came: Compared['came'] = []): Compared => ({ engine: 1, pages, came, went: [], unreadable: false })

const savedRow = (state: 'aligned' | 'failed') => ({ id: 'cmp-1', state }) as RevisionComparisonRow

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(SESSION)
  vi.mocked(listPairComparisons).mockResolvedValue([])
  vi.mocked(writtenFindings).mockResolvedValue(new Set())
  vi.mocked(listDocumentAnnotations).mockResolvedValue([])
  vi.mocked(insertDocumentAnnotations).mockImplementation(async (input) => input.marks.map((_, index) => ({ id: `ann-${index}` })) as never)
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

  it('writes each difference nobody asked for as a change, which takes no number of the sheet’s Anmerkungen', async () => {
    const corridor = change({ found_at: 1, newer_box: { x: 0.6, y: 0.3, w: 0.05, h: 0.04 }, area: 'Corridor', guard: 'level', figures: [{ kind: 'changed', before: '+6.15', after: '+6.12' }] })
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change(), corridor])]))

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toEqual({ status: 'compared', pages: 1, failed: 0, written: 2 })
    const input = vi.mocked(insertDocumentAnnotations).mock.calls[0][0]
    expect(input).toMatchObject({ documentId: 'doc-b', versionId: 'doc-b-v1', authorKind: 'agent', createdBy: 'anna' })
    expect(input).not.toHaveProperty('numberFloor')
    expect(input.marks.map((mark) => [mark.kind, mark.foundIn, mark.foundAt, mark.title])).toEqual([
      ['change', 'cmp-1', 0, 'Unit 4 2.10 m, was 1.80 m'],
      ['change', 'cmp-1', 1, 'Corridor +6.12, was +6.15'],
    ])
    expect(input.marks[1].change).toEqual({ revision: 3, guard: 'level', kind: 'value', area: 'Corridor', before: '+6.15', after: '+6.12', beforeBox: null })
    expect(input.marks.every((mark) => mark.sharedWith?.includes('*'))).toBe(true)
    expect(announce).toHaveBeenCalledWith(SESSION, 'doc-b', ['ann-0', 'ann-1'], 'created', { kind: 'agent' })
  })

  it('keeps each change once as a row in words, with both boxes and the older ink it replaced', async () => {
    const corridor = change({ found_at: 1, kind: 'moved', area: 'Corridor', figures: [], move: { shift_mm: { x: 1, y: 0 }, shift_m: { x: 0.1, y: 0 }, scale: 100 } })
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change(), corridor])]))

    await compareRevisions('org-1', payload)

    const [organizationId, comparisonId, rows] = vi.mocked(saveChanges).mock.calls[0]
    expect([organizationId, comparisonId]).toEqual(['org-1', 'cmp-1'])
    expect(rows.map((row) => [row.foundAt, row.kind, row.words, row.wordsBy])).toEqual([
      [0, 'changed', 'Unit 4 2.10 m, was 1.80 m', 'rule'],
      [1, 'moved', 'Corridor: moved by 10 cm', 'rule'],
    ])
    expect(rows[0]).toMatchObject({ olderBox: { x: 0.2, y: 0.3, w: 0.05, h: 0.04 }, inkBefore: [[2000, 3000, 2500, 3000]] })
    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({ olderPage: 1, declared: null, differences: 2 })
  })

  it('names a sheet that came with no sheet before it, and a page past a third changed as too different', async () => {
    vi.mocked(saveComparison).mockImplementation(async (_pair, page) => savedRow(page === 2 ? 'failed' : 'aligned'))
    const redrawn: EnginePage = { ...alignedPage([], 2), state: 'redrawn', alignment: null, reasons: [{ reason: 'redrawn', side: null, count: 41 }] }
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([]), redrawn], [{ page: 3, number: 'A-103' }]))

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toEqual({ status: 'compared', pages: 3, failed: 2, written: 0 })
    const saved = vi.mocked(saveComparison).mock.calls.map((call) => [call[1], call[3].state, call[3].reasons.map((r) => [r.reason, r.count])])
    expect(saved).toEqual([
      [1, 'aligned', []],
      [2, 'failed', [['too_different', 41]]],
      [3, 'failed', [['page_missing', null]]],
    ])
    expect(vi.mocked(saveChanges).mock.calls[1][2]).toEqual([])
  })

  it('records two Fassungen pdfium cannot open as one page that could not be read', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue({ ...compared([]), unreadable: true })

    expect(await compareRevisions('org-1', payload)).toEqual({ status: 'compared', pages: 1, failed: 1, written: 0 })
    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({ state: 'failed', reasons: [{ reason: 'unreadable' }] })
  })

  it('writes no difference twice when the comparison runs again', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change(), change({ found_at: 1 })])]))
    vi.mocked(writtenFindings).mockResolvedValue(new Set([0, 1]))

    const outcome = await compareRevisions('org-1', payload)

    expect(outcome).toMatchObject({ written: 0 })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
    expect(vi.mocked(announce).mock.calls.map((call) => call[2])).toEqual([[]])
  })

  it('writes nothing when the page could not be aligned, and keeps why', async () => {
    vi.mocked(saveComparison).mockResolvedValue(savedRow('failed'))
    vi.mocked(revisionChangesOf).mockResolvedValue(
      compared([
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
    )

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
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))

    await compareRevisions('org-1', payload)

    expect(vi.mocked(revisionChangesOf).mock.calls[0][0].picked).toEqual([
      { page: 1, older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] },
    ])
  })

  const endTold = () => vi.mocked(announce).mock.calls.map((call) => call[1])

  it('tells the open plan that it ended, whether it found changes, none, or could not compare', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change()])]))
    await compareRevisions('org-1', payload)
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))
    await compareRevisions('org-1', payload)
    vi.mocked(revisionChangesOf).mockResolvedValue({ ...compared([]), unreadable: true })
    await compareRevisions('org-1', payload)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc(id, 'image/png'))
    vi.mocked(findDocumentVersion).mockResolvedValue({ ...version('doc-b-v1', 'doc-b', 1), contentType: null } as DocumentVersion)
    await compareRevisions('org-1', payload)
    expect(endTold()).toEqual(['doc-b', 'doc-b', 'doc-b', 'doc-b'])
  })

  it('keeps and tells that it broke off after the last try, and forgets that once a run went through', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(revisionChangesOf).mockRejectedValue(new Error('the backend is down'))
    await expect(runRevisionChanges('org-1', payload, { last: false })).rejects.toThrow('the backend is down')
    expect(keepInterrupted).not.toHaveBeenCalled()

    await runRevisionChanges('org-1', payload, { last: true })
    const pair = { organizationId: 'org-1', documentId: 'doc-b', versionId: 'doc-b-v1', olderDocumentId: 'doc-a', olderVersionId: 'doc-a-v1' }
    expect(keepInterrupted).toHaveBeenCalledExactlyOnceWith(pair, 3)
    expect(endTold()).toEqual(['doc-b'])

    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))
    await runRevisionChanges('org-1', payload, { last: false })
    expect(dropInterrupted).toHaveBeenCalledExactlyOnceWith(pair)
  })

  it('records a file that is no PDF as not compared, and sends nothing', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc(id, id === 'doc-a' ? 'image/png' : 'application/pdf'))
    vi.mocked(findPublishedVersion).mockResolvedValue({ ...version('doc-a-v1', 'doc-a', 1), contentType: null } as DocumentVersion)

    await compareRevisions('org-1', payload)

    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({ state: 'failed', reasons: [{ reason: 'not_a_drawing' }] })
    expect(revisionChangesOf).not.toHaveBeenCalled()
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
    vi.mocked(revisionChangesOf).mockResolvedValue(
      compared([{ ...alignedPage([]), answers: [{ id: 'ann-11', state: 'changed_here', placed: { page: 1, x: 0.1, y: 0.1, w: 0, h: 0 } }] }])
    )

    await compareRevisions('org-1', { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: null, actor: { userId: 'anna', email: null } })

    expect(findPreviousVersion).toHaveBeenCalledWith('doc-a', 'org-1', 4)
    expect(vi.mocked(revisionChangesOf).mock.calls[0][0].marks.map((mark) => mark.id)).toEqual(['ann-11'])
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
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change()]), alignedPage([change()], 2)]))

    expect(await compareRevisions('org-1', payload)).toEqual({ status: 'compared', pages: 1, failed: 0, written: 1 })
    expect(vi.mocked(saveComparison).mock.calls.map((call) => call[1])).toEqual([2])
  })

  it('hands the page back for points when the run is skipped', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(null)

    await runRevisionChanges('org-1', payload, { last: false })

    expect(releasePickedPages).toHaveBeenCalledWith({ organizationId: 'org-1', ...pair }, [2])
  })

  it('keeps the page waiting while a failed run is tried again, and hands it back after the last try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(revisionChangesOf).mockRejectedValue(new Error('the backend is down'))

    await expect(runRevisionChanges('org-1', payload, { last: false })).rejects.toThrow('the backend is down')
    expect(releasePickedPages).not.toHaveBeenCalled()

    await runRevisionChanges('org-1', payload, { last: true })
    expect(releasePickedPages).toHaveBeenCalledWith({ organizationId: 'org-1', ...pair }, [2])
  })

  it('hands back no page after a run nobody picked points for', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))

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

describe('the open Anmerkungen of the older Fassung', () => {
  const payload = { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3', actor: { userId: 'anna', email: null } }
  const arrival = { newer: doc('doc-a'), older: doc('doc-a'), newerVersionId: 'v4', olderVersionId: 'v3' }

  beforeEach(() => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc('doc-a'))
    vi.mocked(findDocumentVersion).mockImplementation(async (id) => (id === 'v4' ? version('v4', 'doc-a', 4) : version('v3', 'doc-a', 3)))
    vi.mocked(saveComparison).mockImplementation(
      async (_pair, page, _number, outcome) => ({ id: 'cmp-1', page, olderPage: outcome.olderPage, state: outcome.state, answers: outcome.answers }) as RevisionComparisonRow
    )
  })

  it('go on to the newer one after every page is compared, with what each page answered', async () => {
    const answers = [{ id: 'ann-11', state: 'changed_here' as const, placed: { page: 2, x: 0.1, y: 0.1, w: 0, h: 0 } }]
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([]), { ...alignedPage([], 2), answers }]))

    await compareRevisions('org-1', payload)

    expect(carryOnArrival).toHaveBeenCalledWith(SESSION, arrival, [
      { page: 1, olderPage: 1, state: 'aligned', answers: [] },
      { page: 2, olderPage: 2, state: 'aligned', answers: [{ annotationId: 'ann-11', state: 'changed_here', placed: answers[0].placed }] },
    ])
  })

  it('go on unchecked when the Fassungen could not be read', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue({ ...compared([]), unreadable: true })

    await compareRevisions('org-1', payload)

    expect(carryOnArrival).toHaveBeenCalledWith(SESSION, arrival, null)
  })

  it('go on unchecked when the older Fassung has no file to compare with', async () => {
    vi.mocked(findPreviousVersion).mockResolvedValue(null)

    await compareRevisions('org-1', { ...payload, olderVersionId: null })

    expect(vi.mocked(saveComparison).mock.calls[0][3]).toMatchObject({ reasons: [{ reason: 'older_missing' }] })
    expect(carryOnArrival).toHaveBeenCalledWith(SESSION, { ...arrival, olderVersionId: null }, null)
  })

  it('go on unchecked when the comparison broke off, and only after its last try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(revisionChangesOf).mockRejectedValue(new Error('the backend is down'))

    await expect(runRevisionChanges('org-1', payload, { last: false })).rejects.toThrow('the backend is down')
    expect(carryOnArrival).not.toHaveBeenCalled()

    await runRevisionChanges('org-1', payload, { last: true })
    expect(carryOnArrival).toHaveBeenCalledWith(SESSION, arrival, null)
  })

  it('stay where they are on a run for the points a person picked', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))

    await compareRevisions('org-1', { ...payload, pages: [1] })

    expect(carryOnArrival).not.toHaveBeenCalled()
  })
})

describe('telling people after the comparison', () => {
  const tell = { anchorId: 'v4', actorUserId: 'anna', versionId: 'v4', previousUploaderIds: ['ben'], changeSummary: null }
  const payload = { documentId: 'doc-a', versionId: 'v4', olderDocumentId: 'doc-a', olderVersionId: 'v3', actor: { userId: 'anna', email: null }, tell }

  beforeEach(() => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc('doc-a'))
    vi.mocked(findDocumentVersion).mockImplementation(async (id) => (id === 'v4' ? version('v4', 'doc-a', 4) : version('v3', 'doc-a', 3)))
    vi.mocked(saveComparison).mockResolvedValue(savedRow('aligned'))
  })

  it('counts the changes of the pages that aligned, and those to a fire rating', () => {
    const fire = change({ found_at: 1, guard: 'fire_rating' })
    const failed: EnginePage = { ...alignedPage([change()], 3), state: 'failed', alignment: null }
    expect(foundIn([alignedPage([change(), fire]), { ...alignedPage([], 2), more: 3 }, failed])).toEqual({ changes: 5, guarded: 1 })
    expect(foundIn([failed])).toBeNull()
  })

  it('tells once every page is compared, before the open Anmerkungen move on', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([change({ guard: 'fire_rating' })])]))
    const order: string[] = []
    vi.mocked(tellNewRevision).mockImplementationOnce(async () => (order.push('tell'), 1))
    vi.mocked(carryOnArrival).mockImplementationOnce(async () => (order.push('carry'), []))

    await compareRevisions('org-1', payload)

    expect(tellNewRevision).toHaveBeenCalledWith('org-1', 'doc-a', 'doc-a', tell, { changes: 1, guarded: 1 })
    expect(order).toEqual(['tell', 'carry'])
  })

  it('tells without numbers when the Fassungen could not be read', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue({ ...compared([]), unreadable: true })

    await compareRevisions('org-1', payload)

    expect(tellNewRevision).toHaveBeenCalledWith('org-1', 'doc-a', 'doc-a', tell, null)
  })

  it('tells without numbers when the comparison broke off', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(revisionChangesOf).mockRejectedValue(new Error('the backend is down'))

    await runRevisionChanges('org-1', payload, { last: true })

    expect(tellNewRevision).toHaveBeenCalledWith('org-1', 'doc-a', 'doc-a', tell, null)
  })

  it('tells nothing on a run for picked points, or for a comparison nobody announced', async () => {
    vi.mocked(revisionChangesOf).mockResolvedValue(compared([alignedPage([])]))

    await compareRevisions('org-1', { ...payload, pages: [1] })
    await compareRevisions('org-1', { ...payload, tell: undefined })

    expect(tellNewRevision).not.toHaveBeenCalled()
  })
})

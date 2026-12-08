/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { states: vi.fn() } }))
vi.mock('@/lib/files/changes', () => ({ applyFilesStates: vi.fn() }))

import { applyFilesStates, type AppliedFilesDocument } from '@/lib/files/changes'
import { files } from '@/lib/files/client'
import { documentFacts, filesDocument, learned, searchable } from '@/lib/files/files-document.fixtures'
import { makeDocument } from '@/test-utils/db-fixtures'
import { reconcileDocumentStatuses } from './reconcile-status'

const ORG = 'org-1'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(applyFilesStates).mockResolvedValue([])
})

describe('reconcileDocumentStatuses', () => {
  it('asks the file service about the rows, applies its answers as the push does, and shows what reading learned', async () => {
    const read = filesDocument('doc-read', searchable({ learned: learned(documentFacts('Bescheid über die Baubewilligung', 'Bescheid')) }))
    vi.mocked(files.states).mockResolvedValue([read, filesDocument('doc-queued', { state: 'queued' })])
    vi.mocked(applyFilesStates).mockResolvedValue([
      {
        told: read,
        before: makeDocument({ id: 'doc-read', status: 'pending' }),
        after: makeDocument({ id: 'doc-read', status: 'completed', screeningOutcome: 'clean' }),
      } satisfies AppliedFilesDocument,
    ])

    const rows = await reconcileDocumentStatuses(
      [
        { id: 'doc-read', status: 'pending', screeningOutcome: null },
        { id: 'doc-queued', status: 'pending', screeningOutcome: null },
      ],
      ORG,
      'read'
    )

    expect(files.states).toHaveBeenCalledWith(ORG, ['doc-read', 'doc-queued'])
    expect(applyFilesStates).toHaveBeenCalledWith(ORG, [read, expect.objectContaining({ id: 'doc-queued' })], 'read')
    expect(rows).toEqual([
      expect.objectContaining({
        id: 'doc-read',
        status: 'completed',
        screeningOutcome: 'clean',
        summary: 'Bescheid über die Baubewilligung',
        tags: ['Bescheid'],
        inFlight: null,
      }),
      { id: 'doc-queued', status: 'pending', screeningOutcome: null, inFlight: { stage: 'queued' } },
    ])
    expect(rows[0]).not.toHaveProperty('filename')
  })

  it('answers the rows as they were when the file service cannot be asked', async () => {
    vi.mocked(files.states).mockRejectedValue(new Error('file service unreachable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const rows = await reconcileDocumentStatuses([{ id: 'doc-1', status: 'processing' }], ORG, 'read')

    expect(rows).toEqual([{ id: 'doc-1', status: 'processing', inFlight: null }])
    expect(applyFilesStates).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('tells what a document in flight waits for, when the service tries again, and whether search finds it already', async () => {
    const waiting = filesDocument('doc-waiting', { state: 'waiting', reason: 'provider_busy', retry_at: '2026-12-08T10:15:00Z' })
    vi.mocked(files.states).mockResolvedValue([
      waiting,
      filesDocument('doc-reading', { state: 'reading' }),
      { ...filesDocument('doc-findable', { state: 'reading' }), searchable_passages: 14 },
    ])

    const rows = await reconcileDocumentStatuses(
      [
        { id: 'doc-waiting', status: 'processing' },
        { id: 'doc-reading', status: 'processing' },
        { id: 'doc-findable', status: 'processing' },
      ],
      ORG,
      'read'
    )

    expect(rows).toEqual([
      { id: 'doc-waiting', status: 'processing', inFlight: { stage: 'waiting', waitingFor: 'provider_busy', retryAt: '2026-12-08T10:15:00Z' } },
      { id: 'doc-reading', status: 'processing', inFlight: { stage: 'reading', findable: false } },
      { id: 'doc-findable', status: 'processing', inFlight: { stage: 'reading', findable: true } },
    ])
  })

  it('tells nothing in flight about a document the service holds as settled', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-done', { state: 'reading' })])

    const rows = await reconcileDocumentStatuses([{ id: 'doc-done', status: 'completed' }], ORG, 'read')

    expect(rows).toEqual([{ id: 'doc-done', status: 'completed', inFlight: null }])
  })

  it('asks in calls of at most 200 documents', async () => {
    vi.mocked(files.states).mockResolvedValue([])
    const rows = Array.from({ length: 450 }, (_, index) => ({ id: `doc-${index}`, status: 'pending' }))

    await reconcileDocumentStatuses(rows, ORG, 'sweep')

    expect(vi.mocked(files.states).mock.calls.map(([, ids]) => ids.length)).toEqual([200, 200, 50])
  })
})

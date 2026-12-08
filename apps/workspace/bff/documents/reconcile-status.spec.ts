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
        queueAhead: null,
      }),
      { id: 'doc-queued', status: 'pending', screeningOutcome: null, queueAhead: null },
    ])
    expect(rows[0]).not.toHaveProperty('filename')
  })

  it('answers the rows as they were when the file service cannot be asked', async () => {
    vi.mocked(files.states).mockRejectedValue(new Error('file service unreachable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const rows = await reconcileDocumentStatuses([{ id: 'doc-1', status: 'processing' }], ORG, 'read')

    expect(rows).toEqual([{ id: 'doc-1', status: 'processing', queueAhead: null }])
    expect(applyFilesStates).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('asks in calls of at most 200 documents', async () => {
    vi.mocked(files.states).mockResolvedValue([])
    const rows = Array.from({ length: 450 }, (_, index) => ({ id: `doc-${index}`, status: 'pending' }))

    await reconcileDocumentStatuses(rows, ORG, 'sweep')

    expect(vi.mocked(files.states).mock.calls.map(([, ids]) => ids.length)).toEqual([200, 200, 50])
  })
})

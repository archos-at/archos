/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../documents/repository/reconcile', () => ({ applyFilesState: vi.fn() }))
vi.mock('../documents/announce-settled', () => ({ announceSettledIngests: vi.fn(), announceSettledShelves: vi.fn() }))
vi.mock('../upload-batches/settle', () => ({ onDocumentsSettled: vi.fn() }))
vi.mock('./reading-settled', () => ({ queueReadingSettled: vi.fn().mockResolvedValue(true) }))

import { makeDocument } from '@/test-utils/db-fixtures'
import { applyFilesState } from '../documents/repository/reconcile'
import { queueReadingSettled } from './reading-settled'
import { applyEachFilesState, applyFilesStates } from './changes'
import { filesDocument, searchable } from './files-document.fixtures'

describe('applyFilesStates', () => {
  it('queues what follows a settled reading in the transaction that settles the row, and nothing for a document still read', async () => {
    const tx = { marker: 'tx' }
    vi.mocked(applyFilesState).mockImplementation(async (_organizationId, documentId, _revision, _decide, andThen) => {
      const after = makeDocument({ id: documentId, status: documentId === 'doc-1' ? 'completed' : 'processing' })
      await andThen?.(after, tx as never)
      return { before: makeDocument({ id: documentId, status: 'processing' }), after }
    })

    await applyFilesStates('org_1', [filesDocument('doc-1', searchable(), { revision: 6 }), filesDocument('doc-2', { state: 'reading' })], 'push')

    expect(vi.mocked(queueReadingSettled).mock.calls).toEqual([['org_1', 'doc-1', 6, tx]])
  })
})

describe('applyEachFilesState', () => {
  it('applies every document it can and names the ones that failed, so only those are told again', async () => {
    vi.mocked(applyFilesState).mockImplementation(async (_organizationId, documentId) => {
      if (documentId === 'doc-broken') throw new Error('a lock timed out')
      return { before: makeDocument({ id: documentId, status: 'processing' }), after: makeDocument({ id: documentId, status: 'processing' }) }
    })

    const { applied, refused } = await applyEachFilesState(
      'org_1',
      [filesDocument('doc-1', { state: 'reading' }), filesDocument('doc-broken', { state: 'reading' }), filesDocument('doc-2', { state: 'reading' })],
      'push'
    )

    expect(applied.map(({ told }) => told.id)).toEqual(['doc-1', 'doc-2'])
    expect(refused).toEqual(['doc-broken'])
  })
})

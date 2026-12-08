/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../documents/repository/reconcile', () => ({ applyFilesState: vi.fn() }))
vi.mock('../documents/announce-settled', () => ({ announceSettledIngests: vi.fn(), announceSettledShelves: vi.fn() }))
vi.mock('../upload-batches/settle', () => ({ onDocumentsSettled: vi.fn() }))
vi.mock('../search/facets-projector', () => ({ projectReadings: vi.fn().mockResolvedValue(1) }))
vi.mock('./learned', async (actual) => ({
  ...(await actual<typeof import('./learned')>()),
  storePageMapOf: vi.fn().mockResolvedValue(undefined),
  storePermitRecordOf: vi.fn().mockResolvedValue(undefined),
}))

import { makeDocument } from '@/test-utils/db-fixtures'
import { applyFilesState } from '../documents/repository/reconcile'
import { projectReadings } from '../search/facets-projector'
import { applyEachFilesState, applyFilesStates } from './changes'
import { documentFacts, filesDocument, learned, searchable } from './files-document.fixtures'

describe('applyFilesStates', () => {
  it('projects what reading learned about a settled document into the search facets', async () => {
    const facts = { ...documentFacts('Einreichplan', 'Grundriss'), document_type: 'submission_drawing' as const }
    const told = filesDocument('doc-1', searchable({ learned: { ...learned(facts), sheet: { page: 1, document_number: 'EP-101', revision: 'C' } } }))
    vi.mocked(applyFilesState).mockResolvedValue({
      before: makeDocument({ id: 'doc-1', status: 'processing' }),
      after: makeDocument({ id: 'doc-1', status: 'completed' }),
    })

    await applyFilesStates('org_1', [told], 'push')

    expect(projectReadings).toHaveBeenCalledWith('org_1', [
      expect.objectContaining({
        documentId: 'doc-1',
        metadata: expect.objectContaining({
          dossier: expect.objectContaining({ documentType: 'submission_drawing' }),
          revisionFacts: expect.objectContaining({ documentNumber: 'EP-101', revision: 'C' }),
        }),
      }),
    ])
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

/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDocument } from '@/test-utils/db-fixtures'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./repository/ingest-state', () => ({ markDocumentCancelled: vi.fn() }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/upload-batches/settle', () => ({ onDocumentsSettled: vi.fn() }))

import { ConflictError } from '@/lib/api/errors'
import { declareDocuments } from '@/lib/files/declaration'
import { getAccessibleDocument } from './access'
import { reconcileDocumentStatuses } from './reconcile-status'
import { INGEST_NOT_ELIGIBLE, INGEST_RUNNING, INGEST_WOULD_FAIL_AGAIN } from './reingest-codes'
import { reingestDocument } from './reingest'
import { CURRENT_INGEST_READER_VERSION } from './retry-policy'

const session = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession

function holding(...rows: ReturnType<typeof makeDocument>[]) {
  const mocked = vi.mocked(getAccessibleDocument)
  for (const row of rows) mocked.mockResolvedValueOnce(row)
}

async function refusal(promise: Promise<unknown>): Promise<unknown> {
  const error = await promise.then(() => null, (thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(ConflictError)
  return (error as ConflictError).details
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockReset()
})

describe('reingestDocument', () => {
  it('declares a read document again to be read, at the priority asked, and answers the status it now holds', async () => {
    holding(makeDocument({ id: 'doc_1', status: 'completed' }), makeDocument({ id: 'doc_1', status: 'pending' }))

    await expect(reingestDocument(session, 'doc_1', { priority: 'bulk' })).resolves.toEqual({ id: 'doc_1', status: 'pending' })
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], { readAgain: true, priority: 'bulk' })
  })

  it('retries a failed read that a newer reader may pass', async () => {
    holding(
      makeDocument({ id: 'doc_1', status: 'failed', ingestFailureCategory: 'transient', ingestRetryable: true }),
      makeDocument({ id: 'doc_1', status: 'pending' }),
    )

    await expect(reingestDocument(session, 'doc_1')).resolves.toEqual({ id: 'doc_1', status: 'pending' })
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], { readAgain: true, priority: undefined })
  })

  it('refuses a read the file service still runs, after asking it', async () => {
    const running = makeDocument({ id: 'doc_1', status: 'processing' })
    holding(running)
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([running])

    await expect(refusal(reingestDocument(session, 'doc_1'))).resolves.toMatchObject({ code: INGEST_RUNNING })
    expect(reconcileDocumentStatuses).toHaveBeenCalledWith([running], 'org_1', 'read')
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('refuses to read again what would fail the same way', async () => {
    holding(
      makeDocument({
        id: 'doc_1',
        status: 'failed',
        ingestFailureCategory: 'deterministic',
        ingestRetryable: false,
        ingestReaderVersion: CURRENT_INGEST_READER_VERSION,
      }),
    )

    await expect(refusal(reingestDocument(session, 'doc_1'))).resolves.toMatchObject({ code: INGEST_WOULD_FAIL_AGAIN })
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it("refuses to read again an indexed document a machine wrote", async () => {
    holding(makeDocument({ id: 'doc_1', status: 'completed', authoredBy: 'agent' }))

    await expect(refusal(reingestDocument(session, 'doc_1'))).resolves.toMatchObject({ code: INGEST_NOT_ELIGIBLE })
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})

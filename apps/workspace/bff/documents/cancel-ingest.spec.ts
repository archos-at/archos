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

import { declareDocuments } from '@/lib/files/declaration'
import { onDocumentsSettled } from '@/lib/upload-batches/settle'
import { getAccessibleDocument } from './access'
import { cancelIngestResultSchema } from './cancel-wire'
import { cancelDocumentIngest } from './reingest'
import { markDocumentCancelled } from './repository/ingest-state'

const session = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession
const reading = makeDocument({ id: 'doc_1', status: 'processing' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockResolvedValue(reading)
})

describe('cancelDocumentIngest', () => {
  it('stops a read by marking the row cancelled, settling it, and declaring the document kept', async () => {
    vi.mocked(markDocumentCancelled).mockResolvedValue(true)
    vi.mocked(getAccessibleDocument)
      .mockResolvedValueOnce(reading)
      .mockResolvedValueOnce(makeDocument({ id: 'doc_1', status: 'cancelled' }))

    await expect(cancelDocumentIngest(session, 'doc_1')).resolves.toEqual({ id: 'doc_1', result: 'cancelled', status: 'cancelled' })
    expect(markDocumentCancelled).toHaveBeenCalledWith('doc_1', 'org_1')
    expect(onDocumentsSettled).toHaveBeenCalledWith('org_1', [{ id: 'doc_1', status: 'cancelled' }])
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'])
    expect(vi.mocked(declareDocuments).mock.calls[0]).toHaveLength(2)
  })

  it('answers the status a push left when the read settled before the stop, and declares nothing', async () => {
    vi.mocked(markDocumentCancelled).mockResolvedValue(false)
    vi.mocked(getAccessibleDocument)
      .mockResolvedValueOnce(reading)
      .mockResolvedValueOnce(makeDocument({ id: 'doc_1', status: 'completed' }))

    await expect(cancelDocumentIngest(session, 'doc_1')).resolves.toEqual({ id: 'doc_1', result: 'finished', status: 'completed' })
    expect(onDocumentsSettled).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('answers what it saw when the row is gone by the time it looks again', async () => {
    vi.mocked(markDocumentCancelled).mockResolvedValue(false)
    vi.mocked(getAccessibleDocument).mockResolvedValueOnce(reading).mockRejectedValueOnce(new Error('not found'))

    await expect(cancelDocumentIngest(session, 'doc_1')).resolves.toEqual({ id: 'doc_1', result: 'finished', status: 'processing' })
  })

  it('answers the status of a row that had already come to rest, and changes nothing', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(makeDocument({ id: 'doc_1', status: 'failed' }))

    await expect(cancelDocumentIngest(session, 'doc_1')).resolves.toEqual({ id: 'doc_1', result: 'finished', status: 'failed' })
    expect(markDocumentCancelled).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})

describe('the wire schema of the answer', () => {
  it('reads an answer from before the status field', () => {
    expect(cancelIngestResultSchema.parse({ id: 'doc_1', result: 'cancelled' })).toEqual({ id: 'doc_1', result: 'cancelled' })
  })
})

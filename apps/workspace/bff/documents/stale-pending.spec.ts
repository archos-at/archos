/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({
  withSystemReader: vi.fn(async (_organizationId: string, _reader: string, work: () => Promise<unknown>) => work()),
}))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn() }))
vi.mock('./reconcile-status', () => ({ reconcileWithFiles: vi.fn() }))
vi.mock('./repository/ingest-state', () => ({ listUnsettledDocuments: vi.fn() }))

import type { Document } from '@/lib/db/schema/documents'
import { withSystemReader } from '@/lib/db/tenant-context'
import { declareDocuments } from '@/lib/files/declaration'
import { filesDocument } from '@/lib/files/files-document.fixtures'
import { reconcileWithFiles } from './reconcile-status'
import { listUnsettledDocuments } from './repository/ingest-state'
import { STALE_PENDING_AFTER_MINUTES, STALE_PENDING_BATCH, reconcileStalePending } from './stale-pending'

const NOW = new Date('2026-12-08T12:00:00Z')

const unsettled = (id: string, organizationId = 'org-1') => ({ id, organizationId, status: 'uploaded' }) as Document

const toldOf = (...ids: string[]) => ({
  told: new Map(ids.map((id) => [id, filesDocument(id, { state: 'reading' })])),
  updated: new Map<string, Document>(),
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listUnsettledDocuments).mockResolvedValue([])
  vi.mocked(reconcileWithFiles).mockResolvedValue(toldOf())
  vi.mocked(declareDocuments).mockImplementation(async (_organizationId, ids) => ids.map((id) => filesDocument(id, { state: 'queued' })))
})

describe('the sweep of documents nobody heard back about', () => {
  it('asks only about documents that have waited five minutes', async () => {
    await reconcileStalePending(NOW)

    expect(listUnsettledDocuments).toHaveBeenCalledWith(
      new Date(NOW.getTime() - STALE_PENDING_AFTER_MINUTES * 60_000),
      STALE_PENDING_BATCH,
    )
  })

  it('declares a document the file service does not know, which an upload stored and could not declare', async () => {
    vi.mocked(listUnsettledDocuments).mockResolvedValue([unsettled('doc-known'), unsettled('doc-undeclared')])
    vi.mocked(reconcileWithFiles).mockResolvedValue(toldOf('doc-known'))

    const result = await reconcileStalePending(NOW)

    expect(reconcileWithFiles).toHaveBeenCalledWith('org-1', ['doc-known', 'doc-undeclared'], 'sweep')
    expect(declareDocuments).toHaveBeenCalledTimes(1)
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-undeclared'], { priority: 'bulk' })
    expect(result).toEqual({ checked: 2, organizations: 1, declaredAgain: 1, errors: 0 })
  })

  it('declares nothing when the service knows every document: its state was applied by the asking', async () => {
    vi.mocked(listUnsettledDocuments).mockResolvedValue([unsettled('doc-known')])
    vi.mocked(reconcileWithFiles).mockResolvedValue(toldOf('doc-known'))

    const result = await reconcileStalePending(NOW)

    expect(declareDocuments).not.toHaveBeenCalled()
    expect(result.declaredAgain).toBe(0)
  })

  it('asks each organisation under its own reader, and one that fails does not stop the next', async () => {
    vi.mocked(listUnsettledDocuments).mockResolvedValue([unsettled('doc-a', 'org-a'), unsettled('doc-b', 'org-b')])
    vi.mocked(reconcileWithFiles).mockImplementation(async (organizationId) => {
      if (organizationId === 'org-a') throw new Error('the file service did not answer')
      return toldOf()
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await reconcileStalePending(NOW)

    expect(vi.mocked(withSystemReader).mock.calls.map(([organizationId, reader]) => [organizationId, reader])).toEqual([
      ['org-a', 'ingestion-recovery'],
      ['org-b', 'ingestion-recovery'],
    ])
    expect(declareDocuments).toHaveBeenCalledWith('org-b', ['doc-b'], { priority: 'bulk' })
    expect(result).toEqual({ checked: 2, organizations: 2, declaredAgain: 1, errors: 1 })
    logged.mockRestore()
  })
})

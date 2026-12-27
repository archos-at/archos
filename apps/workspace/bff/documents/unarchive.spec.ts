/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('./version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), setDocumentLifecycle: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { getAccessibleDocument } from './access'
import { declareDocuments } from '@/lib/files/declaration'
import { unarchiveDocument } from './unarchive'
import { setDocumentLifecycle } from './version-repository'

const session = { userId: 'u1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession
const archived = {
  id: 'd1',
  projectId: 'p1',
  folderId: null,
  scope: 'project',
  lifecycle: 'archived',
  status: 'stored',
  authoredBy: 'user',
  filename: 'Plan.pdf',
  fileId: '0b7c6f0e-1d2a-4c5b-8e9f-0a1b2c3d4e5f',
  collectionName: 'proj_abc',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(declareDocuments).mockReset().mockResolvedValue([])
})

describe('unarchiveDocument', () => {
  it('makes the document active, then declares it so the file service puts it back into search', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(archived as never)
    const activeAtDeclare: boolean[] = []
    vi.mocked(declareDocuments).mockImplementationOnce(async () => {
      activeAtDeclare.push(vi.mocked(setDocumentLifecycle).mock.calls.length === 1)
      return []
    })

    const result = await unarchiveDocument(session, 'd1')

    expect(setDocumentLifecycle).toHaveBeenCalledWith('d1', 'org-1', 'active')
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['d1'], {})
    expect(activeAtDeclare).toEqual([true])
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'document.unarchived' }))
    expect(result).toEqual({ documentId: 'd1', lifecycle: 'active', ingest: 'queued' })
  })

  it('leaves a held file for its review', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...archived, status: 'quarantined' } as never)
    expect((await unarchiveDocument(session, 'd1')).ingest).toBe('held')
  })

  it('says so when the file service was not told: the document is active and the scheduled reconcile declares it', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(archived as never)
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)

    const result = await unarchiveDocument(session, 'd1')

    expect(result).toEqual({ documentId: 'd1', lifecycle: 'active', ingest: 'failed' })
    expect(setDocumentLifecycle).toHaveBeenCalledWith('d1', 'org-1', 'active')
  })

  it('answers an active document as it is', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...archived, lifecycle: 'active' } as never)
    expect((await unarchiveDocument(session, 'd1')).ingest).toBe('unchanged')
    expect(setDocumentLifecycle).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})

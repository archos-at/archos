/**
 * @vitest-environment node
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/mail-thread/document-threads', () => ({ mailThreadsOfDocuments: vi.fn(async () => new Map()) }))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
  }),
}))

vi.mock('@/lib/documents/document-edits', () => ({
  deleteDocument: vi.fn(),
  renameDocument: vi.fn(),
}))
vi.mock('@/lib/documents/listed-document', () => ({ getListedDocument: vi.fn() }))
vi.mock('@/lib/mail-thread/mail-origins', () => ({ documentMailOrigins: vi.fn(async () => []) }))
vi.mock('@/lib/documents/lifecycle', () => ({
  summarizeDocumentVersions: vi.fn().mockResolvedValue(new Map([['doc-1', { versionCount: 3, state: 'published' }]])),
}))

import { deleteDocument, renameDocument } from '@/lib/documents/document-edits'
import { getListedDocument } from '@/lib/documents/listed-document'
import { documentMailOrigins } from '@/lib/mail-thread/mail-origins'
import type { ListedDocument } from '@/lib/documents/shelf-listing'
import { NameConflictError } from '@/lib/documents/name-conflict'
import { nameConflictOf } from '@/lib/documents/name-conflict-wire'
import { DELETE, GET, PATCH } from './route'

const LISTED: ListedDocument = {
  id: 'doc-1',
  filename: 'plan.pdf',
  displayName: null,
  fileSize: 10,
  contentType: 'application/pdf',
  status: 'completed',
  authoredBy: 'user',
  authoredByProducer: null,
  publishedVersionId: null,
  lifecycle: 'active',
  collectionName: 'proj_c',
  folderId: null,
  originPath: null,
  contentHash: null,
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
  errorMessage: null,
  quarantine: null,
  assignees: [],
}

const read = (id: string) =>
  GET(new Request(`https://grid.test/api/documents/${id}`) as unknown as NextRequest, {
    params: Promise.resolve({ id }),
  })

describe('GET /api/documents/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('names the mails that brought its Fassungen, when the reader may read their thread (D36)', async () => {
    vi.mocked(getListedDocument).mockResolvedValue({ ...LISTED, projectId: 'proj-1' })
    const origin = {
      threadId: 'thread-1',
      entryId: 'entry-1',
      sentAt: '2026-10-14T07:12:00.000Z',
      receivedAt: '2026-10-14T07:14:00.000Z',
      fromName: 'Mag. Anna Huber',
      signerDomain: 'ma37.wien.gv.at',
      forwardedByName: null,
      forwarded: false,
      senderTrust: 'external_verified' as const,
      documentVersionId: 'ver-2',
    }
    vi.mocked(documentMailOrigins).mockResolvedValueOnce([origin])

    const body = await (await read('doc-1')).json()

    expect(body.document.mailOrigins).toEqual([origin])
    expect(documentMailOrigins).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), { id: 'doc-1', projectId: 'proj-1' })
  })
})

const call = (id: string) =>
  DELETE(
    new Request(`https://grid.test/api/documents/${id}`, {
      method: 'DELETE',
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id }) }
  )

const rename = (id: string, body: unknown) =>
  PATCH(
    new Request(`https://grid.test/api/documents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id }) }
  )

describe('DELETE /api/documents/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('deletes the document and returns 204 No Content', async () => {
    vi.mocked(deleteDocument).mockResolvedValue(undefined)

    const response = await call('doc-1')

    expect(response.status).toBe(204)
    expect(deleteDocument).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
      'doc-1',
      expect.any(Request)
    )
  })
})

describe('PATCH /api/documents/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('answers a name the folder already holds with 409 name_conflict, for the dialog to show inline', async () => {
    const conflict = {
      reason: 'name_conflict' as const,
      name: 'Einreichplan.pdf',
      folderId: 'folder-plans',
      existingDocumentId: 'doc-other',
      existingName: 'einreichplan.pdf',
      suggestedName: 'Einreichplan 2.pdf',
    }
    vi.mocked(renameDocument).mockRejectedValue(new NameConflictError(conflict))

    const response = await rename('doc-1', { displayName: 'Einreichplan.pdf' })

    expect(response.status).toBe(409)
    expect(nameConflictOf(await response.json())).toEqual(conflict)
  })
})

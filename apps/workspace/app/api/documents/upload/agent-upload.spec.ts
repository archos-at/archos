/**
 * @vitest-environment node
 *
 * `document-upload` (ADR-0122): the multipart form the dispatcher builds from an
 * agent's base64 body is accepted by this route's own parser, field for field.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callOperation } from '@/lib/agent-api/dispatch'
import { findOperation } from '@/lib/agent-api/catalog'

vi.mock('@/lib/documents/shelf-upload', () => ({
  uploadDocument: vi.fn(),
}))
vi.mock('@/lib/base-knowledge/office/norm-intake', () => ({ uploadToOfficeShelf: vi.fn() }))
vi.mock('@/lib/conversations/restricted-egress', () => ({ requireMayFileFrom: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/shelf-authz', async (original) => ({
  ...(await original<typeof import('@/lib/documents/shelf-authz')>()),
  requireShelfWrite: vi.fn(async () => undefined),
}))
vi.mock('@/lib/documents/shelf-collection', () => ({ shelfCollectionName: vi.fn(async () => 'proj_proj-1') }))
vi.mock('@/lib/documents/upload-links', () => ({
  linkedUploadFile: vi.fn(async (_session: unknown, _id: string, name: string) => new File(['%PDF staged'], name, { type: 'application/pdf' })),
  forgetLinkedUpload: vi.fn(async () => undefined),
  releaseLinkedUpload: vi.fn(async () => undefined),
}))

import { uploadDocument } from '@/lib/documents/shelf-upload'
import { ConversationConfinedError } from '@/lib/api/errors'
import { requireMayFileFrom } from '@/lib/conversations/restricted-egress'
import { requireResourceAccess } from '@/lib/sharing/access'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { ForbiddenError } from '@/lib/api/errors'
import { forgetLinkedUpload, linkedUploadFile, releaseLinkedUpload } from '@/lib/documents/upload-links'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import { POST } from './route'

const session = {
  userId: 'user-1',
  email: 'test@grid.com',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const BATCH = '2f6c3b1e-0d3a-4d2e-9a53-6d1f9d6c2b11'
const STAGED = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(uploadDocument).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'Plan.pdf' })
})

describe('document-upload', () => {
  it('hands the route its file and every field it reads', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    const result = await callOperation(
      op,
      {
        body: {
          files: [{ name: 'Plan.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF fake').toString('base64') }],
          fields: { projectId: 'proj-1', folderId: 'fold-1', originPath: 'EG/Plan.pdf', screeningRelease: 'name', uploadBatchId: BATCH },
        },
      },
      session,
    )

    expect(result.status).toBe(200)
    expect(uploadDocument).toHaveBeenCalledTimes(1)
    const input = vi.mocked(uploadDocument).mock.calls[0]?.[1]
    expect(input).toMatchObject({
      projectId: 'proj-1',
      folderId: 'fold-1',
      originPath: 'EG/Plan.pdf',
      screeningRelease: true,
      uploadBatchId: BATCH,
      revisionOf: null,
      originConversationId: null,
    })
    expect(input?.file.name).toBe('Plan.pdf')
    expect(input?.file instanceof File && (await input.file.text())).toBe('%PDF fake')
  })

  it('files from a conversation only where the filing guard lets it, before anything is stored (ADR-0193)', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    const body = (fields: Record<string, string>) => ({
      body: { files: [{ name: 'Plan.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF').toString('base64') }], fields },
    })

    await callOperation(op, body({ projectId: 'proj-1', folderId: 'fold-1', originConversationId: 's_conv_1' }), session)
    expect(requireResourceAccess).toHaveBeenCalledWith(session, 'conversation', 's_conv_1', 'viewer')
    expect(requireMayFileFrom).toHaveBeenCalledWith(
      { conversationId: 's_conv_1', locale: expect.any(String) },
      { organizationId: 'org-1', projectId: 'proj-1', projectCollection: 'proj_proj-1', folderId: 'fold-1' },
    )
    expect(uploadDocument).toHaveBeenCalledTimes(1)
    expect(vi.mocked(uploadDocument).mock.calls[0]?.[1]).toMatchObject({ originConversationId: 's_conv_1' })

    vi.clearAllMocks()
    vi.mocked(requireMayFileFrom).mockRejectedValueOnce(new ConversationConfinedError('personalShelf', 'nein'))
    const refused = await callOperation(op, body({ projectId: 'proj-1', originConversationId: 's_conv_1' }), session)
    expect(refused.status).toBe(403)
    expect(uploadDocument).not.toHaveBeenCalled()
  })

  it('never lets the agent release an e-mail to the whole project', async () => {
    const form = () => {
      const data = new FormData()
      data.set('file', new File(['Hallo'], 'Anfrage.eml'))
      data.set('projectId', 'proj-1')
      data.set('mailRelease', 'project')
      return new Request('https://grid.test/api/documents/upload', { method: 'POST', body: data })
    }
    const context = { params: Promise.resolve({}) }
    const refused = await runAsActingSession(session, () => POST(form(), context), 'agent')
    expect(refused.status).toBe(403)
    expect(uploadDocument).not.toHaveBeenCalled()
    await runAsActingSession(session, () => POST(form(), context), 'person')
    expect(vi.mocked(uploadDocument).mock.calls[0]?.[1]).toMatchObject({ mailRelease: true })
  })

  it('is refused when the project shelf is asked for without projectId', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    const result = await callOperation(op, { body: { files: [{ name: 'a.pdf', contentBase64: 'YQ==' }], fields: {} } }, session)
    expect(result.status).toBe(400)
    expect(JSON.stringify(result.body)).toMatch(/projectId/)
    expect(uploadDocument).not.toHaveBeenCalled()
  })

  it('asks for write access to the shelf before it looks at the chat’s folders', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    vi.mocked(requireShelfWrite).mockRejectedValueOnce(new ForbiddenError())
    const refused = await callOperation(
      op,
      {
        body: {
          files: [{ name: 'Plan.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF').toString('base64') }],
          fields: { projectId: 'proj-1', folderId: 'fold-1', originConversationId: 's_conv_1' },
        },
      },
      session,
    )
    expect(refused.status).toBe(403)
    expect(requireMayFileFrom).not.toHaveBeenCalled()
    expect(uploadDocument).not.toHaveBeenCalled()
  })

  it('files the bytes an upload link received, named by stagedFileId, and lets the staged copy go', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    const result = await callOperation(
      op,
      { body: { fields: { projectId: 'proj-1', folderId: 'fold-1', stagedFileId: STAGED, name: 'Plan.pdf' } } },
      session,
    )

    expect(result.status).toBe(200)
    expect(linkedUploadFile).toHaveBeenCalledWith(session, STAGED, 'Plan.pdf')
    const input = vi.mocked(uploadDocument).mock.calls[0]?.[1]
    expect(input).toMatchObject({ projectId: 'proj-1', folderId: 'fold-1' })
    expect(input?.file instanceof File && (await input.file.text())).toBe('%PDF staged')
    expect(forgetLinkedUpload).toHaveBeenCalledWith(session, STAGED)
  })

  it('keeps the staged bytes when filing them is refused, so the call can be repeated', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    vi.mocked(uploadDocument).mockRejectedValueOnce(new ForbiddenError())
    const refused = await callOperation(op, { body: { fields: { projectId: 'proj-1', stagedFileId: STAGED, name: 'Plan.pdf' } } }, session)
    expect(refused.status).toBe(403)
    expect(forgetLinkedUpload).not.toHaveBeenCalled()
    expect(releaseLinkedUpload).toHaveBeenCalledWith(session, STAGED)
  })

  it('refuses stagedFileId without a name, and beside a file', async () => {
    const op = findOperation('document-upload')
    if (!op) throw new Error('document-upload is not in the catalog')
    const unnamed = await callOperation(op, { body: { fields: { projectId: 'proj-1', stagedFileId: STAGED } } }, session)
    expect(unnamed.status).toBe(400)
    const both = await callOperation(
      op,
      { body: { files: [{ name: 'a.pdf', contentBase64: 'YQ==' }], fields: { projectId: 'proj-1', stagedFileId: STAGED, name: 'a.pdf' } } },
      session,
    )
    expect(both.status).toBe(400)
    expect(linkedUploadFile).not.toHaveBeenCalled()
    expect(uploadDocument).not.toHaveBeenCalled()
  })
})

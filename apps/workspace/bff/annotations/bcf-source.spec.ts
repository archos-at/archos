/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { makeDocument } from '@/test-utils/db-fixtures'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: { bytes: vi.fn() },
}))

const { getAccessibleDocument } = await import('@/lib/documents/access')
const { FilesRefusal, files } = await import('@/lib/files/client')
const { bcfBytesOf } = await import('./bcf-source')

const session = { userId: 'user-anna', organizationId: 'org-1', email: 'anna@office.example' } as AuthorizedSession
const model = { projectId: 'project-1' } satisfies Pick<Document, 'projectId'>
const MAX = 1024

const bcfDocument = (values: Partial<Document> = {}): Document =>
  makeDocument({ id: 'bcf-1', projectId: 'project-1', filename: 'Koordination KW49.bcfzip', status: 'stored', fileSize: 3, fileId: 'file-bcf-1', ...values })

const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { status?: number; details?: { reason?: string } }) => ({ status: error.status, reason: error.details?.reason ?? null })
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockResolvedValue(bcfDocument())
  vi.mocked(files.bytes).mockResolvedValue(new Response(new Uint8Array([80, 75, 3])))
})

describe('the BCF file an import brings onto a model', () => {
  it('reads a document of the model’s project with the caller’s own read right, by its name and stored bytes', async () => {
    const read = await bcfBytesOf(session, model, { sourceDocumentId: 'bcf-1' }, MAX)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'bcf-1', 'read')
    expect(read).toEqual({ name: 'Koordination KW49.bcfzip', bytes: new Uint8Array([80, 75, 3]) })
    expect(files.bytes).toHaveBeenCalledWith('org-1', 'file-bcf-1')
  })

  it('refuses a document whose file the service no longer holds', async () => {
    vi.mocked(files.bytes).mockRejectedValue(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'gone' }))

    expect(await reasonOf(bcfBytesOf(session, model, { sourceDocumentId: 'bcf-1' }, MAX))).toEqual({ status: 422, reason: 'gone' })
  })

  it('refuses a document the caller may not read, as not found, before any bytes are read', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError())
    expect(await reasonOf(bcfBytesOf(session, model, { sourceDocumentId: 'hidden' }, MAX))).toEqual({ status: 404, reason: null })
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it.each([
    ['another project’s document', { projectId: 'project-2' }, 'other-project'],
    ['an office shelf document', { projectId: null }, 'other-project'],
    ['a document that is no BCF file', { filename: 'Grundriss EG.pdf' }, 'not-bcf'],
    ['a document the screening holds back', { status: 'quarantined' }, 'held'],
  ] as const)('refuses %s, reading no bytes', async (_label, values, reason) => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(bcfDocument(values))
    expect(await reasonOf(bcfBytesOf(session, model, { sourceDocumentId: 'bcf-1' }, MAX))).toEqual({ status: 422, reason })
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it('refuses a document larger than an upload may be', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(bcfDocument({ fileSize: MAX + 1 }))
    expect(await reasonOf(bcfBytesOf(session, model, { sourceDocumentId: 'bcf-1' }, MAX))).toEqual({ status: 413, reason: null })
    expect(files.bytes).not.toHaveBeenCalled()
  })
})

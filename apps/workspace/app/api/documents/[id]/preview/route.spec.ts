/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
  }),
}))

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue({ role: 'project-admin' }),
}))

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(),
}))

vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn(async () => undefined) }))

const link = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { link },
}))

import { GET } from './route'
import { getDb } from '@/lib/db'
import type { getDb as getDbType } from '@/lib/db'
import { FilesRefusal } from '@/lib/files/client'

const asDb = (stub: Record<string, unknown>): ReturnType<typeof getDbType> =>
  stub as unknown as ReturnType<typeof getDbType>

const FILE = '00000000-0000-4000-8000-0000000000f1'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const DOCX_ROW = {
  id: 'doc-1',
  fileId: FILE,
  contentType: DOCX,
  filename: 'Baubeschreibung.docx',
  organizationId: 'org-1',
  projectId: 'proj-1',
  scope: 'project',
}

const withRow = (row: Record<string, unknown> | null): void => {
  vi.mocked(getDb).mockReturnValue(
    asDb({
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(row ? [row] : []),
    })
  )
}

const call = () =>
  GET(new Request('https://grid.test/api/documents/doc-1/preview') as unknown as NextRequest, {
    params: Promise.resolve({ id: 'doc-1' }),
  })

describe('GET /api/documents/[id]/preview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    link.mockResolvedValue({ url: 'https://files.test/preview-url', expires: '2026-12-08T13:00:00Z' })
  })

  it('returns 404 for non-existent document', async () => {
    withRow(null)

    expect((await call()).status).toBe(404)
    expect(link).not.toHaveBeenCalled()
  })

  it('returns 415 for a file the service has no PDF form of', async () => {
    withRow({ ...DOCX_ROW, contentType: 'application/zip', filename: 'archive.zip' })
    link.mockRejectedValue(new FilesRefusal('link', 404, { error: 'no_such_form', message: 'this file has no such form' }))

    expect((await call()).status).toBe(415)
  })

  describe('an office document (ADR-0070)', () => {
    it('links to the PDF form, shown in the browser, never to the original', async () => {
      withRow(DOCX_ROW)

      const response = await call()

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        url: 'https://files.test/preview-url',
        contentType: 'application/pdf',
        rendition: true,
        sourceContentType: DOCX,
        imageUrl: null,
      })
      expect(link).toHaveBeenCalledTimes(1)
      expect(link).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', name: 'Baubeschreibung.pdf', inline: true, seconds: 3600 })
    })

    it('asks for the PDF form of a file whose stored type is empty', async () => {
      withRow({ ...DOCX_ROW, contentType: null, filename: 'Kostenschaetzung.xlsx' })

      const response = await call()

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ rendition: true, sourceContentType: null })
      expect(link).toHaveBeenCalledWith('org-1', FILE, expect.objectContaining({ form: 'pdf', name: 'Kostenschaetzung.pdf' }))
    })

    it('is a 503 when the file service cannot be reached', async () => {
      withRow(DOCX_ROW)
      link.mockRejectedValue(new FilesRefusal('link', 503, { error: 'unavailable', message: 'the store is down' }))

      const response = await call()

      expect(response.status).toBe(503)
      expect(response.headers.get('retry-after')).toBe('5')
      expect(await response.json()).toMatchObject({ code: 'FILES_UNAVAILABLE', details: { reason: 'files-unavailable' } })
    })

    it('links to a PDF as it is, marked as no rendition', async () => {
      withRow({ ...DOCX_ROW, contentType: 'application/pdf', filename: 'plan.pdf' })

      const response = await call()

      expect(await response.json()).toMatchObject({ contentType: 'application/pdf', rendition: false, sourceContentType: null })
      expect(link).toHaveBeenCalledWith('org-1', FILE, { form: 'original', name: 'plan.pdf', inline: true, seconds: 3600 })
    })
  })
})

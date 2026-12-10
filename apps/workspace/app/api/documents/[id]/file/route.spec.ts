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

vi.mock('@/lib/documents/version-content', () => ({ streamVersionFile: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn(async () => undefined) }))

const bytes = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { bytes },
}))

import { GET } from './route'
import { ServiceUnavailableError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { FilesRefusal } from '@/lib/files/client'
import type { getDb as getDbType } from '@/lib/db'

const asDb = (stub: Record<string, unknown>): ReturnType<typeof getDbType> =>
  stub as unknown as ReturnType<typeof getDbType>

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

const FILE = '00000000-0000-4000-8000-0000000000f1'

const PDF_ROW = {
  id: 'doc-1',
  fileId: FILE,
  contentType: 'application/pdf',
  filename: 'Einreichplan Ostfassade.pdf',
  organizationId: 'org-1',
  projectId: 'proj-1',
  scope: 'project',
}

const call = (headers: Record<string, string> = {}): Promise<Response> =>
  GET(new Request('https://grid.test/api/documents/doc-1/file', { headers }) as unknown as NextRequest, {
    params: Promise.resolve({ id: 'doc-1' }),
  })

const refusal = (status: number, error: FilesRefusal['refused']['error']) =>
  new FilesRefusal('bytes', status, { error, message: error })

beforeEach(() => {
  vi.clearAllMocks()
  bytes.mockImplementation(async () => new Response('%PDF-1.7 whole', { headers: { 'content-length': '14' } }))
})

describe('GET /api/documents/[id]/file', () => {
  it('streams the file of the document inline from this origin', async () => {
    withRow(PDF_ROW)

    const response = await call()

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('%PDF-1.7 whole')
    expect(bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'original', range: undefined })
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Length')).toBe('14')
    expect(response.headers.get('Content-Disposition')).toBe(
      `inline; filename="Einreichplan Ostfassade.pdf"; filename*=UTF-8''Einreichplan%20Ostfassade.pdf`
    )
    expect(response.headers.get('Cache-Control')).toBe('private, no-cache')
    expect(response.headers.get('ETag')).toMatch(/^"[\w-]+"$/)
  })

  it('answers 304 without reading storage while the browser holds the current file', async () => {
    withRow(PDF_ROW)
    const etag = (await call()).headers.get('ETag')!
    bytes.mockClear()

    const response = await call({ 'If-None-Match': etag })

    expect(response.status).toBe(304)
    expect(response.headers.get('ETag')).toBe(etag)
    expect(bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).toHaveBeenCalledTimes(1)
  })

  it('sends the new file once the document points at another file', async () => {
    withRow(PDF_ROW)
    const etag = (await call()).headers.get('ETag')!
    withRow({ ...PDF_ROW, fileId: '00000000-0000-4000-8000-0000000000f2' })

    const response = await call({ 'If-None-Match': etag })

    expect(response.status).toBe(200)
    expect(response.headers.get('ETag')).not.toBe(etag)
  })

  it('hands the service’s stream on without reading it', async () => {
    withRow(PDF_ROW)
    let pulled = 0
    bytes.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            pulled += 1
            controller.enqueue(new Uint8Array(64 * 1024))
          },
        })
      )
    )

    const response = await call()

    expect(response.status).toBe(200)
    expect(pulled).toBeLessThan(3)
    await response.body?.cancel()
  })

  it('asks for the range the viewer asked for and answers it as a part', async () => {
    withRow(PDF_ROW)
    bytes.mockResolvedValue(
      new Response('PDF-', {
        status: 206,
        headers: { 'content-range': 'bytes 1-4/14', 'content-length': '4', 'accept-ranges': 'bytes' },
      })
    )

    const response = await call({ Range: 'bytes=1-4' })

    expect(bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'original', range: 'bytes=1-4' })
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 1-4/14')
    expect(response.headers.get('Content-Length')).toBe('4')
    expect(response.headers.get('Accept-Ranges')).toBe('bytes')
    expect(await response.text()).toBe('PDF-')
  })

  it('answers 416 for a range the file does not have', async () => {
    withRow(PDF_ROW)
    bytes.mockRejectedValue(refusal(416, 'unavailable'))

    const response = await call({ Range: 'bytes=900-' })

    expect(response.status).toBe(416)
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('allows same-origin framing so the viewer fallback can render it', async () => {
    withRow(PDF_ROW)

    const response = await call()
    expect(response.headers.get('X-Frame-Options')).toBe('SAMEORIGIN')
    expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'")
  })

  it('is 404 for a document the session cannot reach', async () => {
    withRow(null)
    expect((await call()).status).toBe(404)
    expect(bytes).not.toHaveBeenCalled()
  })

  it('says the file is missing when the row names none, without asking the service', async () => {
    withRow({ ...PDF_ROW, fileId: null })
    const response = await call()
    expect([response.status, (await response.json()).code]).toEqual([410, 'FILE_MISSING'])
    expect(bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('says the file is missing when the service holds no such file, and 503 when it cannot be reached', async () => {
    withRow(PDF_ROW)
    bytes.mockRejectedValue(refusal(404, 'no_such_file'))
    expect((await call()).status).toBe(410)

    bytes.mockRejectedValue(refusal(503, 'unavailable'))
    expect((await call()).status).toBe(503)
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('refuses a file the service has no PDF form of', async () => {
    withRow({ ...PDF_ROW, contentType: 'application/zip', filename: 'archive.zip' })
    bytes.mockRejectedValue(refusal(404, 'no_such_form'))

    expect((await call()).status).toBe(415)
    expect(bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', range: undefined })
  })

  it('never streams an SVG as it is, which would run script in this origin', async () => {
    withRow({ ...PDF_ROW, contentType: 'image/svg+xml', filename: 'logo.svg' })
    bytes.mockRejectedValue(refusal(404, 'no_such_form'))

    expect((await call()).status).toBe(415)
    expect(bytes).not.toHaveBeenCalledWith('org-1', FILE, expect.objectContaining({ form: 'original' }))
  })

  it('keeps the umlauts of the name in filename*, an ASCII fallback beside it, and drops quotes', async () => {
    withRow({ ...PDF_ROW, filename: 'Gebäude"plan.pdf' })

    const response = await call()
    expect(response.headers.get('Content-Disposition')).toBe(
      `inline; filename="Geb_udeplan.pdf"; filename*=UTF-8''Geb%C3%A4udeplan.pdf`,
    )
  })

  it('does not release the bytes when the download log refuses the record', async () => {
    withRow(PDF_ROW)
    let cancelled = false
    bytes.mockResolvedValue(new Response(new ReadableStream<Uint8Array>({ cancel: () => void (cancelled = true) })))
    vi.mocked(recordDocumentAccess).mockRejectedValueOnce(new ServiceUnavailableError('not recorded'))

    const response = await call()

    expect(response.status).toBe(503)
    expect(cancelled).toBe(true)
  })

  describe('a picture, which is its own page', () => {
    it('streams its own bytes as what it is, recorded as a preview', async () => {
      withRow({ ...PDF_ROW, contentType: 'image/jpeg', filename: 'Baustelle Nordseite.jpg' })
      bytes.mockImplementation(async () => new Response('jpeg bytes'))

      const response = await call()

      expect(response.status).toBe(200)
      expect(bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'original', range: undefined })
      expect(response.headers.get('Content-Type')).toBe('image/jpeg')
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(response.headers.get('Content-Disposition')).toBe(
        `inline; filename="Baustelle Nordseite.jpg"; filename*=UTF-8''Baustelle%20Nordseite.jpg`,
      )
      expect(recordDocumentAccess).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'doc-1' }), 'preview')
    })

    it('names its type itself, never echoing the type the upload claimed', async () => {
      withRow({ ...PDF_ROW, contentType: 'image/JPG', filename: 'Baustelle.jpg' })
      bytes.mockImplementation(async () => new Response('jpeg bytes'))

      expect((await call()).headers.get('Content-Type')).toBe('image/jpeg')
    })

    it('refuses a stored type that only starts like a picture, so no browser reads it as a page of HTML', async () => {
      withRow({ ...PDF_ROW, contentType: 'image/png;x=1,text/html', filename: 'evil.png' })

      await call()

      expect(bytes).not.toHaveBeenCalledWith('org-1', FILE, expect.objectContaining({ form: 'original' }))
    })
  })

  describe('an office document', () => {
    const DOCX_ROW = {
      ...PDF_ROW,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filename: 'Baubeschreibung.docx',
    }

    it('streams the PDF form the service makes of it', async () => {
      withRow(DOCX_ROW)

      const response = await call()

      expect(response.status).toBe(200)
      expect(bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', range: undefined })
      expect(response.headers.get('Content-Type')).toBe('application/pdf')
      expect(response.headers.get('Content-Disposition')).toBe(
        `inline; filename="Baubeschreibung.pdf"; filename*=UTF-8''Baubeschreibung.pdf`,
      )
      expect(recordDocumentAccess).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'doc-1' }), 'pdf')
    })
  })
})

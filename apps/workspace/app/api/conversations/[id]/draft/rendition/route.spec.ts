/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))

const requireResourceAccessMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sharing/access', () => ({
  requireResourceAccess: requireResourceAccessMock,
}))

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

const pdf = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { pdf },
}))

import { FilesRefusal, FilesUnreachable } from '@/lib/files/client'
import { forgetDraftRenditions } from '@/lib/conversations/draft-rendition'
import { GET } from './route'

const fetchMock = vi.fn()

const PDF = new TextEncoder().encode('%PDF-1.7\n')
const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x01])

const rawAnswer = (bytes: Uint8Array) => new Response(Buffer.from(bytes), { status: 200 })

const get = (path: string, headers: Record<string, string> = {}) =>
  GET(
    new Request(`https://grid.example/api/conversations/conv-1/draft/rendition?path=${encodeURIComponent(path)}`, {
      headers,
    }),
    { params: Promise.resolve({ id: 'conv-1' }) },
  )

describe('GET /api/conversations/[id]/draft/rendition', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    forgetDraftRenditions()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', fetchMock)
    requireResourceAccessMock.mockResolvedValue({ role: 'viewer' })
    fetchMock.mockImplementation(async () => rawAnswer(DOCX))
    pdf.mockImplementation(async () => new Response(Buffer.from(PDF), { headers: { 'content-type': 'application/pdf' } }))
  })

  it('has the file service make a PDF of a Word draft once, and answers the second read from its cache', async () => {
    const first = await get('/drafts/vermerk.docx')
    const second = await get('/drafts/vermerk.docx')

    expect(first.status).toBe(200)
    expect(first.headers.get('content-type')).toBe('application/pdf')
    expect(first.headers.get('content-disposition')).toMatch(/^inline; filename="vermerk\.pdf"/)
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(PDF)
    expect(second.status).toBe(200)
    expect(pdf).toHaveBeenCalledTimes(1)
    const [organizationId, filename, sent, signal] = pdf.mock.calls[0]
    expect(organizationId).toBe('org_1')
    expect(filename).toBe('vermerk.docx')
    expect(new Uint8Array(sent.body)).toEqual(DOCX)
    expect(sent.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(signal).toBeInstanceOf(AbortSignal)
  })

  it('answers 304 when the browser already holds these bytes', async () => {
    const first = await get('/drafts/vermerk.docx')
    const etag = first.headers.get('etag') ?? ''

    const again = await get('/drafts/vermerk.docx', { 'If-None-Match': etag })

    expect(again.status).toBe(304)
    expect(pdf).toHaveBeenCalledTimes(1)
  })

  it('serves a PDF draft as it is, without asking the file service', async () => {
    fetchMock.mockImplementation(async () => rawAnswer(PDF))

    const res = await get('/drafts/bericht.pdf')

    expect(res.status).toBe(200)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF)
    expect(pdf).not.toHaveBeenCalled()
  })

  it('refuses a draft that has no PDF form', async () => {
    const res = await get('/drafts/tabelle.csv')

    expect(res.status).toBe(422)
    expect(pdf).not.toHaveBeenCalled()
  })

  it.each(['/drafts/seite.html', '/drafts/schnitt.svg', '/drafts/daten.xml', '/drafts/skript.js', '/drafts/ohne-endung'])(
    'never renders %s, so an unchecked run file is never served inline',
    async (path) => {
      fetchMock.mockImplementation(async () => rawAnswer(new TextEncoder().encode('<script>alert(1)</script>')))

      const res = await get(path)

      expect(res.status).toBe(422)
      expect(res.headers.get('content-type')).not.toMatch(/html|svg|xml|javascript/)
      expect(pdf).not.toHaveBeenCalled()
    },
  )

  it('answers a PDF draft as application/pdf, never sniffed, framed only by this origin', async () => {
    fetchMock.mockImplementation(async () => rawAnswer(PDF))

    const res = await get('/drafts/plan.pdf')

    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
  })

  it('says 503 when the file service cannot make PDFs right now', async () => {
    pdf.mockRejectedValue(new FilesRefusal('pdf', 503, { error: 'unavailable', message: 'the converter is down' }))

    const res = await get('/drafts/vermerk.docx')

    expect(res.status).toBe(503)
  })

  it('says 503 when the file service cannot be reached, or gave no answer in time', async () => {
    pdf.mockRejectedValue(new FilesUnreachable('pdf', 'TIMEOUT', new DOMException('aborted', 'AbortError')))

    const res = await get('/drafts/vermerk.docx')

    expect(res.status).toBe(503)
  })

  it('says 502 when the file cannot be made into a PDF, and tries again on the next read', async () => {
    pdf.mockRejectedValueOnce(new FilesRefusal('pdf', 404, { error: 'no_such_form', message: 'this file has no such form' }))

    const failed = await get('/drafts/vermerk.docx')
    const retried = await get('/drafts/vermerk.docx')

    expect(failed.status).toBe(502)
    expect((await failed.json()).details).toMatchObject({ reason: 'rendition-failed' })
    expect(retried.status).toBe(200)
    expect(pdf).toHaveBeenCalledTimes(2)
  })

  it('keeps one office’s rendition from another office', async () => {
    await get('/drafts/vermerk.docx')
    const { requireAuthorizedSession } = await import('@/lib/auth/require-auth')
    vi.mocked(requireAuthorizedSession).mockResolvedValueOnce({
      userId: 'user_2',
      organizationId: 'org_2',
      role: 'member',
      permissions: [],
    } as never)

    await get('/drafts/vermerk.docx')

    expect(pdf).toHaveBeenCalledTimes(2)
  })
})

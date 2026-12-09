/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getAccessibleDocument = vi.hoisted(() => vi.fn())
vi.mock('./access', () => ({ getAccessibleDocument }))
const recordDocumentAccess = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess }))
const bytes = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { bytes },
}))

import { FileMissingError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FilesRefusal } from '@/lib/files/client'
import { viewDocumentHtml } from './document-html-view'

const session = { organizationId: 'org-1', userId: 'u-1' } as AuthorizedSession
const FILE = '00000000-0000-4000-8000-0000000000f1'
const MEBIBYTE = 1024 * 1024

const doc = (over: Record<string, unknown> = {}) => ({
  id: 'doc-1',
  organizationId: 'org-1',
  fileId: FILE,
  filename: 'Bericht.html',
  contentType: 'text/html',
  fileSize: 20,
  ...over,
})

describe('viewDocumentHtml', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccessibleDocument.mockResolvedValue(doc())
    bytes.mockImplementation(async () => new Response('<h1>Hallo</h1>'))
  })

  it('serves an uploaded HTML file as a foreign view with a nonce and no unsafe-inline scripts', async () => {
    const res = await viewDocumentHtml(session, 'doc-1')
    const policy = res.headers.get('content-security-policy') ?? ''

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(policy.startsWith('sandbox allow-scripts')).toBe(true)
    expect(policy).toMatch(/script-src 'nonce-[^']+'/)
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/)
    expect(policy).not.toContain('allow-same-origin')
    expect(await res.text()).toContain('<h1>Hallo</h1>')
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'doc-1')
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-1' }), 'preview')
  })

  it('asks the file service for the document’s file, as its organisation, and for one mebibyte and a byte', async () => {
    await viewDocumentHtml(session, 'doc-1')

    expect(bytes).toHaveBeenCalledWith('org-1', FILE, { range: `bytes=0-${MEBIBYTE}` })
  })

  it('stops reading at one mebibyte when the service answers the whole file', async () => {
    let pulled = 0
    const chunk = new TextEncoder().encode('<p>' + 'x'.repeat(64 * 1024 - 3))
    bytes.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            pulled += 1
            controller.enqueue(chunk)
          },
        })
      )
    )

    const res = await viewDocumentHtml(session, 'doc-1')

    expect((await res.text()).length).toBeLessThan(MEBIBYTE + 64 * 1024)
    expect(pulled).toBeLessThan(40)
  })

  it.each([
    ['a PDF', { contentType: 'application/pdf', filename: 'a.pdf' }],
    ['an SVG', { contentType: 'image/svg+xml', filename: 'a.svg' }],
    ['plain text', { contentType: 'text/plain', filename: 'a.txt' }],
  ])('answers 415 for %s without asking for the file', async (_name, over) => {
    getAccessibleDocument.mockResolvedValue(doc(over))

    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toMatchObject({ status: 415 })
    expect(bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('answers that the file is missing when the service holds no such file, and 503 when it cannot be reached', async () => {
    bytes.mockRejectedValue(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'no such file' }))
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toBeInstanceOf(FileMissingError)

    bytes.mockRejectedValue(new FilesRefusal('bytes', 503, { error: 'unavailable', message: 'the store is down' }))
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toMatchObject({ status: 503 })
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('lets the access gate refuse first', async () => {
    getAccessibleDocument.mockRejectedValue(new NotFoundError())
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toBeInstanceOf(NotFoundError)
    expect(bytes).not.toHaveBeenCalled()
  })

  it('keeps a file cut inside a multi-byte character UTF-8', async () => {
    const head = '<p>' + 'x'.repeat(MEBIBYTE - 4)
    bytes.mockResolvedValue(new Response(head + 'ßßß</p>'))

    const html = await (await viewDocumentHtml(session, 'doc-1')).text()

    expect(html).toContain('<p>xxx')
    expect(html).not.toContain('Ã')
    expect(html).not.toContain('�')
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const getAccessibleDocument = vi.hoisted(() => vi.fn())
vi.mock('./access', () => ({ getAccessibleDocument }))
const recordDocumentAccess = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess }))
const send = vi.hoisted(() => vi.fn())
vi.mock('@/lib/s3', () => ({ s3Client: { send } }))
vi.mock('@/lib/storage/bucket', () => ({ resolveDocumentBucket: () => 'bucket' }))

import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { viewDocumentHtml } from './document-html-view'

const session = { organizationId: 'org-1', userId: 'u-1' } as AuthorizedSession

const doc = (over: Record<string, unknown> = {}) => ({
  id: 'doc-1',
  storageKey: 'k',
  storageBucket: null,
  filename: 'Bericht.html',
  contentType: 'text/html',
  fileSize: 20,
  ...over,
})

const body = (text: string) => ({ Body: { transformToByteArray: async () => new TextEncoder().encode(text) } })

describe('viewDocumentHtml', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccessibleDocument.mockResolvedValue(doc())
    send.mockResolvedValue(body('<h1>Hallo</h1>'))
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

  it('reads at most one mebibyte', async () => {
    await viewDocumentHtml(session, 'doc-1')
    expect(send.mock.calls[0][0].input.Range).toBe('bytes=0-1048575')
  })

  it.each([
    ['a PDF', { contentType: 'application/pdf', filename: 'a.pdf' }],
    ['an SVG', { contentType: 'image/svg+xml', filename: 'a.svg' }],
    ['plain text', { contentType: 'text/plain', filename: 'a.txt' }],
  ])('answers 415 for %s without reading the object', async (_name, over) => {
    getAccessibleDocument.mockResolvedValue(doc(over))

    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toMatchObject({ status: 415 })
    expect(send).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('answers not found when there is no stored file or the object cannot be read', async () => {
    getAccessibleDocument.mockResolvedValue(doc({ storageKey: null }))
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toBeInstanceOf(NotFoundError)

    getAccessibleDocument.mockResolvedValue(doc())
    send.mockRejectedValue(new Error('NoSuchKey'))
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toBeInstanceOf(NotFoundError)
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('lets the access gate refuse first', async () => {
    getAccessibleDocument.mockRejectedValue(new NotFoundError())
    await expect(viewDocumentHtml(session, 'doc-1')).rejects.toBeInstanceOf(NotFoundError)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('viewDocumentHtml truncation without a stored size', () => {
  it('reads the total from ContentRange so a cut multi-byte character stays UTF-8', async () => {
    const full = new TextEncoder().encode('<p>Straße</p>')
    const cut = full.subarray(0, full.length - 'e</p>'.length - 1)
    getAccessibleDocument.mockResolvedValue(doc({ fileSize: null }))
    send.mockResolvedValue({
      ContentRange: `bytes 0-${cut.length - 1}/${full.length}`,
      Body: { transformToByteArray: async () => cut },
    })

    const res = await viewDocumentHtml(session, 'doc-1')

    const html = await res.text()
    expect(html).toContain('<p>Stra')
    expect(html).not.toContain('Ã')
  })
})

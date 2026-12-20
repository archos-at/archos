/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(() => {
    throw new Error('the signed image route must not require a session')
  }),
}))

vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))

const isFolderVisibleToMember = vi.fn()
vi.mock('@/lib/authz/folder-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/folder-access')>()),
  isFolderVisibleToMember: (...args: unknown[]) => isFolderVisibleToMember(...args),
}))

const thumbnail = vi.hoisted(() => vi.fn())
const bytes = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { thumbnail, bytes },
}))

import { GET } from './route'
import { FilesRefusal } from '@/lib/files/client'
import { buildDocumentImageUrl } from '@/lib/images/signed-image-url'
import type { getDb as getDbType } from '@/lib/db'

const ORG = 'org-1'
const DOC = 'doc-1'
const USER = 'user-1'
const FILE = '00000000-0000-4000-8000-0000000000f1'

const asDb = (stub: Record<string, unknown>): ReturnType<typeof getDbType> =>
  stub as unknown as ReturnType<typeof getDbType>

async function stubDocument(row: Record<string, unknown> | null) {
  const { getDb } = await import('@/lib/db')
  vi.mocked(getDb).mockReturnValue(
    asDb({
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(row ? [row] : []),
    })
  )
}

const imageRow = {
  id: DOC,
  fileId: FILE,
  contentType: 'image/png',
  filename: 'site.png',
  organizationId: ORG,
  scope: 'project',
  projectId: 'proj-1',
  folderId: 'folder-1',
}

function call(query: string) {
  return GET(
    new Request(`https://grid.test/api/documents/${DOC}/image${query}`) as unknown as NextRequest,
    { params: Promise.resolve({ id: DOC }) }
  )
}

function signedQuery(documentId = DOC, variant: 'original' | 'thumb' = 'original') {
  const url = buildDocumentImageUrl(ORG, USER, documentId, variant)
  if (!url) throw new Error('signing unexpectedly disabled')
  return url.slice(url.indexOf('?'))
}

describe('GET /api/documents/[id]/image', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-signing-secret')
    thumbnail.mockReset().mockImplementation(async () => new Response('jpeg', { headers: { 'content-length': '4' } }))
    bytes.mockReset().mockImplementation(async () => new Response('png!', { headers: { 'content-length': '4' } }))
    isFolderVisibleToMember.mockReset().mockResolvedValue(true)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('asks again whether the person the URL names may still read the folder', async () => {
    await stubDocument(imageRow)

    await call(signedQuery())

    expect(isFolderVisibleToMember).toHaveBeenCalledWith(ORG, 'proj-1', 'folder-1', USER)
  })

  it('404s, and asks for no bytes, once that person has lost the folder', async () => {
    await stubDocument(imageRow)
    isFolderVisibleToMember.mockResolvedValue(false)

    const response = await call(signedQuery())

    expect(response.status).toBe(404)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('refuses an unsigned request', async () => {
    await stubDocument(imageRow)

    const response = await call('')

    expect(response.status).toBe(403)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('refuses a forged signature', async () => {
    await stubDocument(imageRow)

    const response = await call(signedQuery().replace(/sig=[0-9a-f]+/, 'sig=' + 'a'.repeat(64)))

    expect(response.status).toBe(403)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('refuses a signature minted for a different document', async () => {
    await stubDocument(imageRow)

    const response = await call(signedQuery('doc-2'))

    expect(response.status).toBe(403)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('refuses a signature whose org claim was tampered with', async () => {
    await stubDocument(imageRow)

    const response = await call(signedQuery().replace(/org=[^&]+/, 'org=org-2'))

    expect(response.status).toBe(403)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('does not serve a non-image document even with a valid signature', async () => {
    await stubDocument({ ...imageRow, contentType: 'application/pdf', filename: 'plan.pdf' })

    const response = await call(signedQuery())

    expect(response.status).toBe(404)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('serves the image itself, from the file of the organization the signature names', async () => {
    await stubDocument(imageRow)

    const response = await call(signedQuery())

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await response.text()).toBe('png!')
    expect(bytes).toHaveBeenCalledWith(ORG, FILE)
    expect(thumbnail).not.toHaveBeenCalled()
  })

  it('serves the file service’s thumbnail as JPEG for the thumb variant, of a PDF too', async () => {
    await stubDocument({ ...imageRow, contentType: 'application/pdf', filename: 'plan.pdf' })

    const response = await call(signedQuery(DOC, 'thumb'))

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/jpeg')
    expect(await response.text()).toBe('jpeg')
    expect(thumbnail).toHaveBeenCalledWith(ORG, FILE)
    expect(bytes).not.toHaveBeenCalled()
  })

  it('404s when the file has no thumbnail', async () => {
    await stubDocument(imageRow)
    thumbnail.mockRejectedValue(new FilesRefusal('thumbnail', 404, { error: 'no_such_form', message: 'this file has no such form' }))

    const response = await call(signedQuery(DOC, 'thumb'))

    expect(response.status).toBe(404)
  })

  it('404s when the thumbnail is empty (#366)', async () => {
    await stubDocument(imageRow)
    thumbnail.mockResolvedValue(new Response(null, { headers: { 'content-length': '0' } }))

    const response = await call(signedQuery(DOC, 'thumb'))

    expect(response.status).toBe(404)
  })

  it('is disabled rather than open when no signing secret is configured', async () => {
    const query = signedQuery()
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    await stubDocument(imageRow)

    const response = await call(query)

    expect(response.status).toBe(503)
    expect(bytes).not.toHaveBeenCalled()
    expect(thumbnail).not.toHaveBeenCalled()
  })
})

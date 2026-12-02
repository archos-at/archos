/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import { ApiError } from '@/lib/api/errors'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1', role: 'member' }),
}))

const calls = vi.hoisted(() => [] as string[])
const refuseLicensedFileForAgent = vi.hoisted(() => vi.fn())
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent }))
const viewDocumentHtml = vi.hoisted(() => vi.fn())
vi.mock('@/lib/documents/document-html-view', () => ({ viewDocumentHtml }))

import { GET } from './route'

const get = (headers: Record<string, string> = { 'Sec-Fetch-Dest': 'iframe' }) =>
  GET(new Request('https://grid.test/api/documents/doc-1/view', { headers }) as unknown as NextRequest, {
    params: Promise.resolve({ id: 'doc-1' }),
  })

describe('GET /api/documents/[id]/view', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    calls.length = 0
    refuseLicensedFileForAgent.mockImplementation(async () => void calls.push('guard'))
    viewDocumentHtml.mockImplementation(async () => {
      calls.push('view')
      return new Response('<p>x</p>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    })
  })

  it('answers the view after the licensed-file guard, for the session and document', async () => {
    const res = await get()

    expect(res.status).toBe(200)
    expect(calls).toEqual(['guard', 'view'])
    expect(viewDocumentHtml).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 'doc-1')
  })

  it('refuses a top-level navigation before the guard or the document is touched', async () => {
    const res = await get({ 'Sec-Fetch-Dest': 'document' })
    expect(res.status).toBe(403)
    expect(await res.text()).toContain('FRAME_ONLY')
    expect(refuseLicensedFileForAgent).not.toHaveBeenCalled()
    expect(viewDocumentHtml).not.toHaveBeenCalled()
  })

  it('maps a non-HTML document to 415 without answering a body', async () => {
    viewDocumentHtml.mockRejectedValue(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only an HTML document opens as a view'))
    expect((await get()).status).toBe(415)
  })

  it('does not read the document when the guard refuses', async () => {
    refuseLicensedFileForAgent.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'licensed'))
    expect((await get()).status).toBe(403)
    expect(viewDocumentHtml).not.toHaveBeenCalled()
  })
})

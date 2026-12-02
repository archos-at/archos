/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const requireResourceAccess = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess }))
const fetchDraftFromBackend = vi.hoisted(() => vi.fn())
vi.mock('./draft-backend', () => ({ fetchDraftFromBackend }))

import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { draftFileType } from './draft-media'
import { downloadConversationDraft, viewConversationDraft } from './draft-file'

const session = { organizationId: 'org-1', userId: 'u-1' } as AuthorizedSession

const answer = (text: string) => new Response(new TextEncoder().encode(text), { status: 200 })

describe('viewConversationDraft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireResourceAccess.mockResolvedValue({ role: 'viewer' })
    fetchDraftFromBackend.mockResolvedValue(answer('<h1>Ansicht</h1>'))
  })

  it('serves an HTML draft as an agent view behind the conversation gate', async () => {
    const res = await viewConversationDraft(session, 'conv-1', '/drafts/ansicht.html')
    const policy = res.headers.get('content-security-policy') ?? ''

    expect(requireResourceAccess).toHaveBeenCalledWith(session, 'conversation', 'conv-1', 'viewer')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('etag')).toBeTruthy()
    expect(policy).toContain("script-src 'unsafe-inline'")
    expect(policy).not.toContain('nonce-')
    expect(policy).not.toContain('allow-same-origin')
    expect(await res.text()).toContain('<h1>Ansicht</h1>')
  })

  it.each(['/drafts/a.md', '/drafts/a.svg', '/drafts/a.xlsx', '/drafts/a.pdf', '/drafts/a.xml'])(
    'answers 415 for %s',
    async (path) => {
      fetchDraftFromBackend.mockResolvedValue(answer('x'))
      await expect(viewConversationDraft(session, 'conv-1', path)).rejects.toMatchObject({ status: 415 })
    },
  )

  it('does not address the backend when the reader may not see the conversation', async () => {
    requireResourceAccess.mockRejectedValue(new NotFoundError())
    await expect(viewConversationDraft(session, 'conv-1', '/drafts/a.html')).rejects.toBeInstanceOf(NotFoundError)
    expect(fetchDraftFromBackend).not.toHaveBeenCalled()
  })

  it('still downloads the same draft as a sandboxed attachment, never as HTML', async () => {
    const res = await downloadConversationDraft(session, 'conv-1', '/drafts/ansicht.html')
    expect(res.headers.get('content-type')).toBe('text/plain')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment;/)
  })
})

describe('draftFileType for html', () => {
  it('previews as html yet is never filed', () => {
    expect(draftFileType('/drafts/a.html')).toMatchObject({ format: 'html', preview: 'html', filing: 'refused', contentType: 'text/plain' })
    expect(draftFileType('/drafts/a.htm')?.preview).not.toBe('html')
  })
})

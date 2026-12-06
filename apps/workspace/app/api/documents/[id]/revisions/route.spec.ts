/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1', email: 'test@grid.com', role: 'admin' }),
}))

vi.mock('@/lib/documents/sheet-revisions', () => ({
  listSheetRevisions: vi.fn(),
  uploadNextRevision: vi.fn(),
}))

import { NotFoundError } from '@/lib/api/errors'
import { OlderTitleBlockError } from '@/lib/documents/older-revision'
import { OlderTitleBlockRefusal, uploadNextRevision as sendNextRevision } from '@/lib/documents/sheet-revisions-client'
import { listSheetRevisions, uploadNextRevision } from '@/lib/documents/sheet-revisions'
import { GET, POST } from './route'

const params = { params: Promise.resolve({ id: 'doc-1' }) }
const OLDER = { reason: 'older_title_block' as const, file: { code: 'B', issuedOn: '2026-11-06' }, current: { code: 'C', issuedOn: '2026-11-27', number: 3 } }

const post = (fields: Record<string, string | File>) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return POST(new Request('https://grid.test/api/documents/doc-1/revisions', { method: 'POST', body: form }) as unknown as NextRequest, params)
}

describe('/api/documents/[id]/revisions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET lists the sheet’s revisions for the session', async () => {
    vi.mocked(listSheetRevisions).mockResolvedValue({ documentId: 'doc-1', revisions: [], nextCursor: null })
    const response = await GET(new Request('https://grid.test/api/documents/doc-1/revisions?limit=20') as unknown as NextRequest, params)
    expect(response.status).toBe(200)
    expect(listSheetRevisions).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'doc-1', { limit: 20 })
  })

  it('GET answers 404 for a sheet the reader cannot see', async () => {
    vi.mocked(listSheetRevisions).mockRejectedValue(new NotFoundError())
    const response = await GET(new Request('https://grid.test/api/documents/doc-1/revisions') as unknown as NextRequest, params)
    expect(response.status).toBe(404)
  })

  it('POST warns by default and accepts on "Upload anyway"', async () => {
    vi.mocked(uploadNextRevision).mockResolvedValue({ documentId: 'doc-1', unchanged: false, revision: null })
    const file = new File(['%PDF'], 'A-102.pdf', { type: 'application/pdf' })
    expect((await post({ file })).status).toBe(201)
    expect(vi.mocked(uploadNextRevision).mock.calls[0][3]).toBe('warn')
    await post({ file, olderRevision: 'accept' })
    expect(vi.mocked(uploadNextRevision).mock.calls[1][3]).toBe('accept')
  })

  it('POST refuses without a file', async () => {
    expect((await post({ olderRevision: 'warn' })).status).toBe(400)
    expect(uploadNextRevision).not.toHaveBeenCalled()
  })

  it('POST answers an older title block with 409 and the readings, which the client turns into the warning', async () => {
    vi.mocked(uploadNextRevision).mockRejectedValue(new OlderTitleBlockError(OLDER))
    const response = await post({ file: new File(['%PDF'], 'A-102.pdf', { type: 'application/pdf' }) })
    expect(response.status).toBe(409)
    const refusal = await sendNextRevision('doc-1', new File(['%PDF'], 'A-102.pdf'), 'warn', async () => response).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(OlderTitleBlockRefusal)
    expect((refusal as OlderTitleBlockRefusal).older).toEqual(OLDER)
  })
})

/**
 * @vitest-environment node
 *
 * The project upload takes the older document's id when the reader filed the
 * file as its new Fassung (ADR-0099), and refuses anything that is not an id.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
    permissions: [],
    featureFlags: null,
  }),
}))
vi.mock('@/lib/documents/shelf-upload', () => ({
  uploadDocument: vi.fn(),
}))
vi.mock('@/lib/base-knowledge/office/norm-intake', () => ({ uploadToOfficeShelf: vi.fn() }))

import { uploadDocument } from '@/lib/documents/shelf-upload'
import { POST } from './route'

const post = (fields: Record<string, string>) => {
  const form = new FormData()
  form.set('file', new File(['x'], 'EG_Grundriss_Index_C.pdf', { type: 'application/pdf' }))
  form.set('projectId', 'proj-1')
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return POST(new NextRequest('https://grid.test/api/documents/upload', { method: 'POST', body: form }), {
    params: Promise.resolve({}),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(uploadDocument).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'x.pdf' })
})

describe('POST /api/documents/upload — a folder that holds the name', () => {
  it('asks the person when the upload says nothing: the service refuses with the conflict', async () => {
    await post({})

    expect(uploadDocument).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ onConflict: 'refuse' }), expect.any(Request))
  })

  it.each(['replace', 'keep_both', 'skip'])('passes the person’s choice „%s“ on', async (choice) => {
    const response = await post({ onConflict: choice })

    expect(response.status).toBe(200)
    expect(uploadDocument).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ onConflict: choice }), expect.any(Request))
  })
})

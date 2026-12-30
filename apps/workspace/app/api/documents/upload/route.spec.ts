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
    role: 'member',
    permissions: [],
    featureFlags: null,
  }),
}))
vi.mock('@/lib/documents/shelf-upload', () => ({
  uploadDocument: vi.fn(),
}))
vi.mock('@/lib/office-shelf/office-pages', () => ({ joinOfficePages: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/conversations/restricted-egress', () => ({ requireMayFileFrom: vi.fn() }))
vi.mock('@/lib/base-knowledge/office/norm-intake', () => ({ uploadToOfficeShelf: vi.fn() }))
vi.mock('@/lib/file-server/recognise', () => ({ lookSoon: vi.fn() }))

vi.mock('@/lib/projects/belongs-elsewhere', () => ({ mayBelongTo: vi.fn(async () => null) }))

import { mayBelongTo } from '@/lib/projects/belongs-elsewhere'
import { joinOfficePages } from '@/lib/office-shelf/office-pages'
import { uploadToOfficeShelf } from '@/lib/base-knowledge/office/norm-intake'
import { uploadDocument } from '@/lib/documents/shelf-upload'
import { lookSoon } from '@/lib/file-server/recognise'
import { POST } from './route'

const post = (fields: Record<string, string>, headers: Record<string, string> = {}) => {
  const form = new FormData()
  form.set('file', new File(['x'], 'EG_Grundriss_Index_C.pdf', { type: 'application/pdf' }))
  form.set('projectId', 'proj-1')
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return POST(new NextRequest('https://grid.test/api/documents/upload', { method: 'POST', body: form, headers }), {
    params: Promise.resolve({}),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(uploadDocument).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'x.pdf' })
})

describe('POST /api/documents/upload — from a chat into the office library', () => {
  const fromChat = () => post({ scope: 'office_shelf', projectId: '', originConversationId: 'conv-1', folderId: 'f-1' })

  it('takes a page or a picture for one from everyone in the office', async () => {
    vi.mocked(joinOfficePages).mockResolvedValue(true)
    vi.mocked(uploadToOfficeShelf).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'x.md' })

    expect((await fromChat()).status).toBe(200)
    expect(joinOfficePages).toHaveBeenCalledWith('org-1', [expect.objectContaining({ name: 'EG_Grundriss_Index_C.pdf' })], 'f-1')
    expect(uploadToOfficeShelf).toHaveBeenCalledTimes(1)
  })

  it('refuses any other file of who does not manage the library', async () => {
    vi.mocked(joinOfficePages).mockResolvedValue(false)

    expect((await fromChat()).status).toBe(403)
    expect(uploadToOfficeShelf).not.toHaveBeenCalled()
  })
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

describe('POST /api/documents/upload — a file the office’s server may hold too', () => {
  it('is looked for there once it is new in the project', async () => {
    await post({})
    expect(lookSoon).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'user-1' }), 'proj-1', 'd1')
  })

  it.each([{ unchanged: true }, { skipped: true }])('is not looked for when nothing new came: %o', async (over) => {
    vi.mocked(uploadDocument).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'x.pdf', ...over } as never)
    expect((await post({})).status).toBe(200)
    expect(lookSoon).not.toHaveBeenCalled()
  })
})

describe('POST /api/documents/upload — a file that seems to belong to another project', () => {
  const OTHER = { projectId: 'proj-2', projectName: '2024_017 Lindengasse' }

  it('is filed where the person put it, and the answer names the other project', async () => {
    vi.mocked(mayBelongTo).mockResolvedValueOnce(OTHER)
    const response = await post({ folderId: 'f-1', originPath: '2024_017 Lindengasse/EG_Grundriss_Index_C.pdf' })
    expect(await response.json()).toEqual({ documentId: 'd1', status: 'uploaded', filename: 'x.pdf', mayBelongTo: OTHER })
    expect(mayBelongTo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'user-1' }), {
      projectId: 'proj-1',
      folderId: 'f-1',
      name: 'EG_Grundriss_Index_C.pdf',
      originPath: '2024_017 Lindengasse/EG_Grundriss_Index_C.pdf',
    })
  })

  it('is filed all the same when that cannot be told', async () => {
    vi.mocked(mayBelongTo).mockRejectedValueOnce(new Error('no database'))
    const response = await post({})
    expect(response.status).toBe(200)
    expect(await response.json()).not.toHaveProperty('mayBelongTo')
  })

  it.each([{ unchanged: true }, { skipped: true }, { replaced: true }])('is not asked about when the project knows it: %o', async (over) => {
    vi.mocked(uploadDocument).mockResolvedValue({ documentId: 'd1', status: 'uploaded', filename: 'x.pdf', ...over } as never)
    await post({})
    expect(mayBelongTo).not.toHaveBeenCalled()
  })
})

describe('POST /api/documents/upload — sent again under one key', () => {
  it('passes the key on, and nothing that is no UUID', async () => {
    const key = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
    await post({}, { 'Idempotency-Key': key })
    await post({}, { 'Idempotency-Key': 'upload 1' })

    expect(vi.mocked(uploadDocument).mock.calls.map(([, input]) => input.uploadKey)).toEqual([key, null])
  })
})

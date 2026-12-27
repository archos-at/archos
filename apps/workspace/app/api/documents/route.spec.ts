/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    email: 'a@b.test',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'admin',
    permissions: [],
    accessToken: '',
    name: null,
    featureFlags: null,
  }),
}))
vi.mock('@/lib/documents/document-listing', () => ({
  listDocumentsPage: vi.fn().mockResolvedValue({ documents: [], nextCursor: null }),
}))
vi.mock('@/lib/documents/lifecycle', () => ({
  summarizeDocumentVersions: vi.fn().mockResolvedValue(new Map()),
}))

import { listDocumentsPage } from '@/lib/documents/document-listing'
import { withNearestSpelling } from '@/lib/documents/level-spelling'
import { encodeDocumentLevelCursor } from '@/lib/documents/list-cursor'
import { GET } from './route'

const call = (query: string) =>
  GET(new Request(`https://grid.test/api/documents${query}`), {
    params: Promise.resolve({}),
  })

describe('GET /api/documents', () => {
  it('refuses a value the flag cannot hold, rather than reading it as false', async () => {
    const response = await call('?projectId=proj_1&includeArchived=yes')
    expect(response.status).toBe(400)
  })

  it('passes a decoded cursor to the service and returns the next one', async () => {
    const cursor = { sort: 'added', dir: 'desc', value: '2026-01-01T00:00:00.123456', id: '00000000-0000-4000-8000-000000000001' } as const
    vi.mocked(listDocumentsPage).mockResolvedValueOnce({ documents: [], nextCursor: 'next-page' })

    const response = await call(`?projectId=proj_1&cursor=${encodeDocumentLevelCursor(cursor)}`)

    expect(response.status).toBe(200)
    expect(vi.mocked(listDocumentsPage).mock.calls.at(-1)?.[2]).toMatchObject({ level: { cursor } })
    expect(await response.json()).toMatchObject({ documents: [], nextCursor: 'next-page' })
  })

  it('has the shelf offer the nearest spelling, and answers with it', async () => {
    vi.mocked(listDocumentsPage).mockResolvedValueOnce({ documents: [], nextCursor: null, suggestion: 'Grundriss' })
    expect(await (await call('?projectId=proj_1&q=Grundris')).json()).toMatchObject({ documents: [], suggestion: 'Grundriss' })
    expect(vi.mocked(listDocumentsPage).mock.calls.at(-1)?.[3]).toBe(withNearestSpelling)
  })

  describe('a level read', () => {

    it('reads the root for folderId=root', async () => {
      await call('?projectId=proj_1&folderId=root')
      expect(vi.mocked(listDocumentsPage).mock.calls.at(-1)?.[2]).toMatchObject({ level: { folderId: null, limit: 100 } })
    })

    it('clamps the limit instead of refusing it', async () => {
      await call('?projectId=proj_1&folderId=root&limit=100000')
      expect(vi.mocked(listDocumentsPage).mock.calls.at(-1)?.[2]).toMatchObject({ level: { limit: 500 } })
      await call('?projectId=proj_1&folderId=root&limit=0')
      expect(vi.mocked(listDocumentsPage).mock.calls.at(-1)?.[2]).toMatchObject({ level: { limit: 1 } })
    })

    it('refuses a cursor read under another order', async () => {
      const cursor = encodeDocumentLevelCursor({
        sort: 'name',
        dir: 'asc',
        value: 'plan.pdf',
        id: '00000000-0000-4000-8000-000000000001',
      })
      expect((await call(`?projectId=proj_1&folderId=root&sort=size&cursor=${cursor}`)).status).toBe(400)
    })
  })
})

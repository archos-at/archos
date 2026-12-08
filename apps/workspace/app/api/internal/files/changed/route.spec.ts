/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/documents/repository/ingest-state', () => ({ organizationsOfDocuments: vi.fn() }))
vi.mock('@/lib/files/changes', () => ({ applyFilesStates: vi.fn() }))
vi.mock('@/lib/files/learned-forward', () => ({ forwardLearned: vi.fn() }))

import { UpstreamError } from '@/lib/api/errors'
import { getTenantContext } from '@/lib/db/tenant-context'
import { organizationsOfDocuments } from '@/lib/documents/repository/ingest-state'
import { applyFilesStates, type AppliedFilesDocument } from '@/lib/files/changes'
import { filesDocument, searchable } from '@/lib/files/files-document.fixtures'
import { forwardLearned } from '@/lib/files/learned-forward'
import { POST } from './route'

const push = (body: string, token: string | null = 'test-token') =>
  POST(
    new Request('http://localhost/api/internal/files/changed', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-internal-token': token } : {}) },
      body,
    })
  )

const told = {
  documents: [
    filesDocument('doc-a', searchable(), { revision: 4 }),
    filesDocument('doc-b', { state: 'reading' }, { revision: 2 }),
    filesDocument('doc-c', { state: 'queued' }, { revision: 7 }),
    filesDocument('doc-gone', { state: 'kept' }, { revision: 1 }),
  ],
}

describe('POST /api/internal/files/changed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(organizationsOfDocuments).mockResolvedValue(
      new Map([
        ['doc-a', 'org-1'],
        ['doc-b', 'org-2'],
        ['doc-c', 'org-1'],
      ])
    )
    vi.mocked(applyFilesStates).mockImplementation(async (_organizationId, documents) =>
      documents.map((document) => ({ told: document }) as AppliedFilesDocument)
    )
  })

  it('refuses a caller without the internal token, and applies nothing', async () => {
    expect((await push(JSON.stringify(told), null)).status).toBe(403)
    expect(applyFilesStates).not.toHaveBeenCalled()
    expect(forwardLearned).not.toHaveBeenCalled()
  })

  it('refuses a body that is not a push of the file service', async () => {
    expect((await push('{"documents": [{"id": "doc-a"}]}')).status).toBe(400)
    expect((await push('not json')).status).toBe(400)
    expect(applyFilesStates).not.toHaveBeenCalled()
  })

  it("applies each document inside its own organization, skips one no organization holds, and forwards the body as it came", async () => {
    const seen: Array<{ organizationId: string; ids: string[]; scope: unknown }> = []
    vi.mocked(applyFilesStates).mockImplementation(async (organizationId, documents, settledBy) => {
      expect(settledBy).toBe('push')
      seen.push({ organizationId, ids: documents.map((document) => document.id), scope: getTenantContext() })
      return documents.map((document) => ({ told: document }) as AppliedFilesDocument)
    })
    const body = JSON.stringify(told)

    const response = await push(body)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documents: 4, applied: 3 })
    expect(organizationsOfDocuments).toHaveBeenCalledWith(['doc-a', 'doc-b', 'doc-c', 'doc-gone'])
    expect(seen.map(({ organizationId, ids }) => ({ organizationId, ids }))).toEqual([
      { organizationId: 'org-1', ids: ['doc-a', 'doc-c'] },
      { organizationId: 'org-2', ids: ['doc-b'] },
    ])
    expect(seen[0].scope).toMatchObject({ organizationId: 'org-1' })
    expect(forwardLearned).toHaveBeenCalledWith(body)
  })

  it('fails the push when the agent host is not told, so the service sends it again', async () => {
    vi.mocked(forwardLearned).mockRejectedValue(new UpstreamError('The agent host answered 503 to what reading learned'))

    const response = await push(JSON.stringify(told))

    expect(response.status).toBeGreaterThanOrEqual(500)
    expect(applyFilesStates).toHaveBeenCalledTimes(2)
  })
})

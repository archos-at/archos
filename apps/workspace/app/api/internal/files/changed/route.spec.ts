/**
 * @vitest-environment node
 */
// @disk-inputs: tests/fixtures/files-changed.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/documents/repository/ingest-state', () => ({ organizationsOfDocuments: vi.fn() }))
vi.mock('@/lib/files/changes', () => ({ applyEachFilesState: vi.fn() }))

import { getTenantContext } from '@/lib/db/tenant-context'
import { organizationsOfDocuments } from '@/lib/documents/repository/ingest-state'
import { applyEachFilesState, type AppliedFilesDocument } from '@/lib/files/changes'
import { filesDocument, searchable } from '@/lib/files/files-document.fixtures'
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
    filesDocument('aaaaaaaa-0000-4000-8000-000000000000', searchable(), { revision: 4 }),
    filesDocument('bbbbbbbb-0000-4000-8000-000000000000', { state: 'reading' }, { revision: 2 }),
    filesDocument('cccccccc-0000-4000-8000-000000000000', { state: 'queued' }, { revision: 7 }),
    filesDocument('dddddddd-0000-4000-8000-000000000000', { state: 'kept' }, { revision: 1 }),
  ],
}

describe('POST /api/internal/files/changed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(organizationsOfDocuments).mockResolvedValue(
      new Map([
        ['aaaaaaaa-0000-4000-8000-000000000000', 'org-1'],
        ['bbbbbbbb-0000-4000-8000-000000000000', 'org-2'],
        ['cccccccc-0000-4000-8000-000000000000', 'org-1'],
      ])
    )
    vi.mocked(applyEachFilesState).mockImplementation(async (_organizationId, documents) => ({
      applied: documents.map((document) => ({ told: document }) as AppliedFilesDocument),
      refused: [],
    }))
  })

  it('refuses a caller without the internal token, and applies nothing', async () => {
    expect((await push(JSON.stringify(told), null)).status).toBe(403)
    expect(applyEachFilesState).not.toHaveBeenCalled()
  })

  it('refuses a body that is not a push of the file service', async () => {
    expect((await push('{"told": []}')).status).toBe(400)
    expect((await push('not json')).status).toBe(400)
    expect(applyEachFilesState).not.toHaveBeenCalled()
  })

  it('asks again only for a document that does not fit the contract, and applies the rest', async () => {
    const unknown = { ...told.documents[0], id: 'eeeeeeee-0000-4000-8000-000000000000', state: 'pondering' }
    const response = await push(JSON.stringify({ documents: [unknown, told.documents[2]] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documents: 2, applied: 1, refused: ['eeeeeeee-0000-4000-8000-000000000000'] })
    expect(vi.mocked(applyEachFilesState).mock.calls.map(([organizationId, documents]) => [organizationId, documents.map(({ id }) => id)])).toEqual([
      ['org-1', ['cccccccc-0000-4000-8000-000000000000']],
    ])
  })

  it("asks again for one organization's documents when they fail, and still applies the other organization's", async () => {
    vi.mocked(applyEachFilesState).mockImplementation(async (organizationId, documents) => {
      if (organizationId === 'org-1') throw new Error('the database went away')
      return { applied: documents.map((document) => ({ told: document }) as AppliedFilesDocument), refused: [] }
    })

    const response = await push(JSON.stringify(told))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documents: 4, applied: 1, refused: ['aaaaaaaa-0000-4000-8000-000000000000', 'cccccccc-0000-4000-8000-000000000000'] })
  })

  it('passes on the documents the organization could not apply', async () => {
    vi.mocked(applyEachFilesState).mockImplementation(async (_organizationId, documents) => ({
      applied: [],
      refused: documents.map(({ id }) => id).filter((id) => id === 'bbbbbbbb-0000-4000-8000-000000000000'),
    }))

    expect(await (await push(JSON.stringify(told))).json()).toEqual({ documents: 4, applied: 0, refused: ['bbbbbbbb-0000-4000-8000-000000000000'] })
  })

  it('applies each document inside its own organization and skips one no organization holds', async () => {
    const seen: Array<{ organizationId: string; ids: string[]; scope: unknown }> = []
    vi.mocked(applyEachFilesState).mockImplementation(async (organizationId, documents, settledBy) => {
      expect(settledBy).toBe('push')
      seen.push({ organizationId, ids: documents.map((document) => document.id), scope: getTenantContext() })
      return { applied: documents.map((document) => ({ told: document }) as AppliedFilesDocument), refused: [] }
    })
    const response = await push(JSON.stringify(told))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documents: 4, applied: 3, refused: [] })
    expect(organizationsOfDocuments).toHaveBeenCalledWith(
      ['aaaaaaaa-0000-4000-8000-000000000000', 'bbbbbbbb-0000-4000-8000-000000000000', 'cccccccc-0000-4000-8000-000000000000', 'dddddddd-0000-4000-8000-000000000000'],
      expect.any(String),
    )
    expect(seen.map(({ organizationId, ids }) => ({ organizationId, ids }))).toEqual([
      { organizationId: 'org-1', ids: ['aaaaaaaa-0000-4000-8000-000000000000', 'cccccccc-0000-4000-8000-000000000000'] },
      { organizationId: 'org-2', ids: ['bbbbbbbb-0000-4000-8000-000000000000'] },
    ])
    expect(seen[0].scope).toMatchObject({ organizationId: 'org-1' })
  })

  it('hears a forgotten document whose row is gone without applying it', async () => {
    const fixture = readFileSync(join(process.cwd(), 'tests/fixtures/files-changed.json'), 'utf8')
    const pushed = JSON.parse(fixture) as { documents: Array<{ id: string; state: string }> }
    const forgotten = pushed.documents.filter((document) => document.state === 'forgotten')
    const kept = pushed.documents.filter((document) => document.state !== 'forgotten')
    vi.mocked(organizationsOfDocuments).mockResolvedValue(new Map(kept.map((document) => [document.id, 'org-1'])))

    const response = await push(fixture)

    expect(response.status).toBe(200)
    expect(forgotten).toHaveLength(1)
    const applied = vi.mocked(applyEachFilesState).mock.calls.flatMap(([, documents]) => documents.map((document) => document.id))
    expect(applied).not.toContain(forgotten[0].id)
    expect((await response.json()).refused).toEqual([])
  })
})

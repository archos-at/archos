// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  fetchDocumentRow,
  fetchLevelPage,
  levelPageUrl,
} from './level-client'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('levelPageUrl', () => {
  it("names the level, its order and page size beside the shelf's own parameters", () => {
    const url = levelPageUrl({
      list: '/api/documents',
      listParams: { projectId: 'proj-1' },
      folderId: null,
      sort: 'added',
      dir: 'desc',
      limit: 100,
    })
    const [path, query] = url.split('?')
    expect(path).toBe('/api/documents')
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      projectId: 'proj-1',
      folderId: 'root',
      sort: 'added',
      dir: 'desc',
      limit: '100',
    })
  })

  it('leaves the folder out for a search across the shelf, and carries the filters the server answers', () => {
    const params = new URLSearchParams(
      levelPageUrl({
        list: '/api/documents',
        listParams: { scope: 'office_shelf' },
        sort: 'name',
        dir: 'asc',
        q: '  Grundriss ',
        states: ['failed', 'reading'],
        agentAuthoredOnly: true,
        includeArchived: true,
        limit: 50,
      }).split('?')[1],
    )
    expect(params.has('folderId')).toBe(false)
    expect(params.get('q')).toBe('Grundriss')
    expect(params.get('state')).toBe('failed,reading')
    expect(params.get('authoredBy')).toBe('agent')
    expect(params.get('includeArchived')).toBe('true')
  })
})

describe('fetchLevelPage', () => {
  it('passes the rows through and reads the cursor', async () => {
    const fetcher = vi.fn(async () => json({ documents: [{ id: 'd1' }], nextCursor: 'next', collectionName: 'archiv_o' }))
    const page = await fetchLevelPage('/api/documents?scope=office_shelf&folderId=root', { fetcher })
    expect(page).toEqual({ documents: [{ id: 'd1' }], nextCursor: 'next', collectionName: 'archiv_o' })
  })

  it('throws the status of a refusal', async () => {
    const fetcher = vi.fn(async () => json({}, 400))
    await expect(fetchLevelPage('/api/documents', { fetcher })).rejects.toMatchObject({ status: 400 })
  })
})

describe('fetchDocumentRow', () => {
  it.each([403, 404])('answers null for a document this reader may not open (%s)', async (status) => {
    expect(await fetchDocumentRow('gone', { fetcher: vi.fn(async () => json({}, status)) })).toBeNull()
  })

  it('throws any other failure', async () => {
    await expect(fetchDocumentRow('x', { fetcher: vi.fn(async () => json({}, 500)) })).rejects.toMatchObject({ status: 500 })
  })
})

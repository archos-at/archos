/**
 * @vitest-environment node
 *
 * The requests the closing debrief makes on a project's memory and experience,
 * and the status each failure carries. The debrief reports every failure of
 * these calls as one failed state, so the status must be what the caller gets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  listProjectMemory,
  moveProjectMemoryNote,
} from './project-memory-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const JSON_HEADERS = { 'Content-Type': 'application/json' }

describe('listProjectMemory', () => {
  it('carries the cursor of the next page when there is one', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }))

    await listProjectMemory('p-1', { limit: 200, cursor: 'c 2' })

    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p-1/memory?limit=200&cursor=c+2')
  })
})

describe('moveProjectMemoryNote', () => {
  it('PATCHES a project note at the project route with its new topic', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ item: { id: 'm-1' } }))

    await moveProjectMemoryNote('p-1', { id: 'm-1', scope: 'project' }, 'Stellplätze')

    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p-1/memory/m-1', {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ topic: 'Stellplätze' }),
    })
  })

  it('PATCHES an office note at the organization route, and a null topic clears it', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ item: { id: 'o-1' } }))

    await moveProjectMemoryNote('p-1', { id: 'o-1', scope: 'organization' }, null)

    expect(fetchMock).toHaveBeenCalledWith('/api/organization/memory/o-1', {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ topic: null }),
    })
  })
})

/**
 * @vitest-environment node
 *
 * The requests „Mein Gedächtnis“ makes on the person's own notes
 * (`/api/user/memory`, ADR-0180), and the status each failure carries: the
 * panel tells a 409 on an edit (another note already says it) from any other
 * failure, so the status must be what the caller gets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearPersonalMemory,
  listPersonalMemory,
  removePersonalMemoryNote,
  renamePersonalMemoryTopic,
} from './personal-memory-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('listPersonalMemory', () => {
  it('carries the limit and the cursor of the next page', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }))

    await listPersonalMemory({ limit: 200, cursor: 'c 2' })

    expect(fetchMock).toHaveBeenCalledWith('/api/user/memory?limit=200&cursor=c+2')
  })
})

describe('removePersonalMemoryNote', () => {
  it('deletes one note and answers nothing', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))

    await expect(removePersonalMemoryNote('n-1')).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith('/api/user/memory/n-1', { method: 'DELETE' })
  })
})

describe('clearPersonalMemory', () => {
  it('deletes the whole collection and answers how many notes went', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ removed: 4 }))

    await expect(clearPersonalMemory()).resolves.toEqual({ removed: 4 })
    expect(fetchMock).toHaveBeenCalledWith('/api/user/memory', { method: 'DELETE' })
  })
})

describe('renamePersonalMemoryTopic', () => {
  it('throws the typed error with the status and the refusal details when the write is refused', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ details: { reason: 'topic_too_long' } }, { status: 400 }))

    await expect(renamePersonalMemoryTopic({ from: 'Brandschutz', to: 'x'.repeat(41) })).rejects.toMatchObject({
      status: 400,
      reason: 'topic_too_long',
    })
  })
})

/**
 * @vitest-environment node
 *
 * The JSON-patch request that accepts a suggested fact, and the status a refused
 * patch carries back to the debrief.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { applyProjectProfileFact } from './project-profile-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('applyProjectProfileFact', () => {
  it('POSTs one add operation at the fact path', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}))

    await applyProjectProfileFact('p-1', 'project_phase', 'submission_planning')

    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p-1/profile/patches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patch: [{ op: 'add', path: '/facts/project_phase', value: 'submission_planning' }] }),
    })
  })
})

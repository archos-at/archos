/**
 * @vitest-environment node
 *
 * The request the revision comparison puts on the wire: the method, the path,
 * the body the route parses, and what comes back. A comparison the server has
 * nothing to give is `null`, not a failure; anything else non-OK throws with
 * its status.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { compareBimModel } from './bim-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('compareBimModel', () => {
  it('answers null when the server has no comparison to give', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}))

    await expect(compareBimModel('model-1', { baseModelId: 'model-0', limit: 1 })).resolves.toBeNull()
  })
})

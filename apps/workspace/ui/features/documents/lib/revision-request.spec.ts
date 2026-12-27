// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RevisionRequestError, requestRevisionLink } from './revision-request'

const mockFetch = vi.fn()
const FACTS = {
  supersededBy: null,
  supersedes: [{ id: 'doc-a', filename: 'Grundriss_A.pdf' }],
  suggestion: null,
  changeSummary: null,
}

describe('revision-request', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('PUTs the older document and the flag to the newer one’s route', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'doc-b', revision: FACTS, older: { id: 'doc-a', revision: null } })))

    const { newer: facts } = await requestRevisionLink('doc-b', 'doc-a', true)

    expect(facts).toEqual(FACTS)
    expect(mockFetch).toHaveBeenCalledWith('/api/documents/doc-b/revision', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ older: 'doc-a', linked: true }),
    })
  })

  it('answers the facts of both documents', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'doc-b', revision: FACTS, older: { id: 'doc-a', revision: FACTS } })))

    expect(await requestRevisionLink('doc-b', 'doc-a', false)).toEqual({ newer: FACTS, older: FACTS })
  })

  it('throws the status of a refusal', async () => {
    mockFetch.mockResolvedValue(new Response('{}', { status: 403 }))

    await expect(requestRevisionLink('doc-b', 'doc-a', true)).rejects.toMatchObject({ name: 'RevisionRequestError', status: 403 })
  })

  it('throws status 0 when nothing answered', async () => {
    mockFetch.mockRejectedValue(new TypeError('network'))

    const error = await requestRevisionLink('doc-b', 'doc-a', true).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RevisionRequestError)
    expect((error as RevisionRequestError).status).toBe(0)
  })
})

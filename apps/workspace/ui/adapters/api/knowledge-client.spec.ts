/**
 * @vitest-environment node
 *
 * The URLs and the query the knowledge client puts on the wire, and the status
 * it surfaces. The RIS reader shows a 429 as "busy" and every other failure as
 * unavailable, so the status must reach the caller intact.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiRequestError } from './api-error'
import { getRisDocument } from './knowledge-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getRisDocument', () => {
  const document = { url: 'https://ris', title: 'ABGB', text: 'Text', truncated: false }

  it('sends the passage with the reference when there is one', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(document))

    await getRisDocument('ref-1', 'Der Vertrag')

    expect(fetchMock).toHaveBeenCalledWith('/api/ris/document?reference=ref-1&passage=Der+Vertrag')
  })

  it('surfaces a rate limit with its 429 status, which the reader shows as busy', async () => {
    fetchMock.mockResolvedValueOnce(new Response('slow down', { status: 429 }))

    const failure = await getRisDocument('ref-1').catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ApiRequestError)
    expect(failure).toMatchObject({ status: 429 })
  })
})

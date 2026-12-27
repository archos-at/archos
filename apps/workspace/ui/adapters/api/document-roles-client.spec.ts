/**
 * @vitest-environment node
 *
 * The requests the document-roles client puts on the wire. A refused bind keeps
 * its envelope, because the field logs it; a refused read or removal keeps only
 * the status.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bindDocumentRole,
  DocumentRoleRequestError,
} from './document-roles-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('bindDocumentRole', () => {
  it('keeps the refusal envelope, so the field can log what the server said', async () => {
    const envelope = { error: 'document is not in this project' }
    fetchMock.mockResolvedValueOnce(Response.json(envelope, { status: 422 }))

    const failure = await bindDocumentRole('p-1', {
      documentId: 'd-1',
      role: 'zoning_plan',
      scopeInstanceId: null,
    }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(DocumentRoleRequestError)
    expect(failure).toMatchObject({ status: 422, body: envelope })
  })

  it('keeps no body when the refusal is not an envelope', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 500 }))

    const failure = await bindDocumentRole('p-1', {
      documentId: 'd-1',
      role: 'zoning_plan',
      scopeInstanceId: null,
    }).catch((error: unknown) => error)

    expect(failure).toMatchObject({ status: 500, body: null })
  })
})

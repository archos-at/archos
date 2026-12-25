/**
 * @vitest-environment node
 *
 * The URLs, methods and bodies the project lifecycle client puts on the wire,
 * and the refusal it carries back. The callers branch on the status (a 409 is
 * "someone moved it first", a 403 on the deletions list is "nothing to show")
 * and show the server's own sentence when the envelope has one, so both must
 * arrive intact.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiRequestError } from './api-error'
import {
  deleteProject,
  ProjectRequestError,
  restoreProject,
  setProjectStatus,
} from './project-lifecycle-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const JSON_HEADERS = { 'Content-Type': 'application/json' }

describe('project changes', () => {
  it('deletes with a DELETE that names the project again, and answers the grace deadline', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ purgeAfter: '2026-12-01T00:00:00Z' }))

    await expect(deleteProject('p-1', 'Wohnhaus')).resolves.toEqual({ purgeAfter: '2026-12-01T00:00:00Z' })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p-1', {
      method: 'DELETE',
      headers: JSON_HEADERS,
      body: JSON.stringify({ confirmName: 'Wohnhaus' }),
    })
  })

  it('answers an empty deletion when the success body is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }))

    await expect(deleteProject('p-1', 'Wohnhaus')).resolves.toEqual({})
  })
})

describe('refusals', () => {
  it('carries the status and the server sentence, so a 409 can be told apart', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'Schon geändert' }, { status: 409 }))

    const failure = await setProjectStatus('p-1', { status: 'active' }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ProjectRequestError)
    expect(failure).toBeInstanceOf(ApiRequestError)
    expect(failure).toMatchObject({ status: 409, serverMessage: 'Schon geändert' })
  })

  it('carries no server sentence when the refusal body is not an envelope', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 500 }))

    const failure = await restoreProject('p-1').catch((error: unknown) => error)

    expect(failure).toMatchObject({ status: 500, serverMessage: null })
  })
})

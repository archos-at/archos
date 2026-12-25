/**
 * @vitest-environment node
 *
 * The roster read: every page is fetched, in order, and a refused page throws
 * with its status. The overview tile and the folder picker both rely on the
 * roster being complete.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { listPeopleWithAccess } from './project-members-client'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const member = (userId: string, role: string | null, officeAccess = false) => ({
  userId,
  name: `Person ${userId}`,
  email: null,
  profilePictureUrl: null,
  role,
  officeAccess,
})

describe('listPeopleWithAccess', () => {
  it('names who has a role or an office role that opens every project, over every page', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ members: [member('u-1', 'owner')], nextCursor: 'c-2' }))
      .mockResolvedValueOnce(Response.json({ members: [member('u-2', null, true), member('u-3', null)], nextCursor: null }))

    const roster = await listPeopleWithAccess('p-1')

    expect(roster.map((entry) => entry.userId)).toEqual(['u-1', 'u-2'])
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      '/api/projects/p-1/members?scope=organization&limit=200',
      '/api/projects/p-1/members?scope=organization&limit=200&cursor=c-2',
    ])
  })
})

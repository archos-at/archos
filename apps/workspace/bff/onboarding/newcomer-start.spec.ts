import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ wrote: vi.fn(), projects: vi.fn(), chatProjects: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: mocks.projects, listChatProjects: mocks.chatProjects }))
vi.mock('./written-in-organization', () => ({ hasWrittenInOrganization: mocks.wrote }))

import { firstProjectOf, newcomerStartFor } from './newcomer-start'

const session = { organizationId: 'org', userId: 'me' } as never
const project = (id: string, status = 'active') => ({ id, name: `Project ${id}`, status })

beforeEach(() => {
  mocks.wrote.mockResolvedValue(false)
  mocks.projects.mockResolvedValue([project('a'), project('old', 'closed'), ...['b', 'c', 'd', 'e'].map((id) => project(id))])
})

describe('the start of a person who has written nothing yet', () => {
  it('leads into their first open projects', async () => {
    const start = await newcomerStartFor(session)
    expect(start?.projects.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('is for nobody who has written, or has no project to go to', async () => {
    mocks.wrote.mockResolvedValue(true)
    expect(await newcomerStartFor(session)).toBeNull()
    mocks.wrote.mockResolvedValue(false)
    mocks.projects.mockResolvedValue([project('old', 'closed')])
    expect(await newcomerStartFor(session)).toBeNull()
  })
})

describe('the first place of a person who has written nothing yet', () => {
  it('is the newest open project they can ask in', async () => {
    mocks.chatProjects.mockResolvedValue([project('old', 'closed'), project('new'), project('older')])
    expect(await firstProjectOf(session)).toBe('new')
  })

  it('is no project for somebody who has written, or has none to ask in', async () => {
    mocks.chatProjects.mockResolvedValue([project('old', 'closed')])
    expect(await firstProjectOf(session)).toBeNull()
    mocks.chatProjects.mockResolvedValue([project('new')])
    mocks.wrote.mockResolvedValue(true)
    expect(await firstProjectOf(session)).toBeNull()
  })
})

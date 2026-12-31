import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ wrote: vi.fn(), projects: vi.fn(), prefs: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: mocks.projects }))
vi.mock('@/lib/user-preferences/service', () => ({ getUserPreferences: mocks.prefs }))
vi.mock('./written-in-organization', () => ({ hasWrittenInOrganization: mocks.wrote }))

import { newcomerStartFor } from './newcomer-start'
import { TOUR_SEEN_KEYS } from './product-tour'

const session = { organizationId: 'org', userId: 'me' } as never
const project = (id: string, status = 'active') => ({ id, name: `Project ${id}`, status })

beforeEach(() => {
  mocks.wrote.mockResolvedValue(false)
  mocks.projects.mockResolvedValue([project('a'), project('old', 'closed'), ...['b', 'c', 'd', 'e'].map((id) => project(id))])
  mocks.prefs.mockResolvedValue({})
})

describe('the start of a person who has written nothing yet', () => {
  it('leads into their open projects, and counts the ones it does not name', async () => {
    const start = await newcomerStartFor(session)
    expect(start?.projects.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd'])
    expect(start).toMatchObject({ moreProjects: 1, offersTour: true })
  })

  it('offers the tour until it was seen', async () => {
    mocks.prefs.mockResolvedValue({ [TOUR_SEEN_KEYS.welcome]: true })
    expect(await newcomerStartFor(session)).toMatchObject({ offersTour: false })
  })

  it('is for nobody who has written, or has no project to go to', async () => {
    mocks.wrote.mockResolvedValue(true)
    expect(await newcomerStartFor(session)).toBeNull()
    mocks.wrote.mockResolvedValue(false)
    mocks.projects.mockResolvedValue([project('old', 'closed')])
    expect(await newcomerStartFor(session)).toBeNull()
  })
})

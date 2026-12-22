import { beforeEach, describe, expect, test, vi } from 'vitest'

const added = vi.hoisted(() => vi.fn())
const activity = vi.hoisted(() => vi.fn())
const points = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn())
const SEES = vi.hoisted(() => ({ hiddenFolderIds: ['f-closed'], reader: { kind: 'member', userId: 'me' } }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('@/lib/annotations/project-repository', () => ({ countProjectAnnotations: points }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocumentsAddedSince: added }))
vi.mock('./service', () => ({ projectOverviewReader: async () => SEES }))

import { getProjectStanding } from './project-standing'

const session = { organizationId: 'org-1', userId: 'me' } as never

beforeEach(() => {
  added.mockReset().mockResolvedValue({ total: 7, newest: [{ id: 'd1', filename: 'stored.pdf', displayName: 'Grundriss.pdf' }] })
  points.mockReset().mockResolvedValue(2)
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({ p1: '2026-12-05T00:00:00.000Z' })
})

describe('what waits in a project for the person who opens it', () => {
  test('the documents someone else added since this person last wrote here, as this person may see them', async () => {
    expect(await getProjectStanding(session, 'p1')).toEqual({
      projectId: 'p1',
      newDocuments: { total: 7, newest: [{ id: 'd1', name: 'Grundriss.pdf' }] },
      openPoints: 2,
    })
    expect(added).toHaveBeenCalledWith('p1', 'org-1', { ...SEES, since: new Date('2026-12-05T00:00:00.000Z'), notBy: 'me', limit: 5 })
  })

  test('the open points are this person’s own, through the same eyes', async () => {
    await getProjectStanding(session, 'p1')
    expect(points).toHaveBeenCalledWith('org-1', 'p1', { ...SEES, statuses: ['open'], assigneeUserId: 'me' })
  })

  test('a person who never wrote here has no new documents', async () => {
    activity.mockResolvedValue({})
    expect((await getProjectStanding(session, 'p1')).newDocuments).toEqual({ total: 0, newest: [] })
    expect(added).not.toHaveBeenCalled()
  })

  test('nobody without access to the project reads it', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getProjectStanding(session, 'p1')).rejects.toThrow('denied')
    expect(added).not.toHaveBeenCalled()
    expect(points).not.toHaveBeenCalled()
  })
})

import { beforeEach, describe, expect, test, vi } from 'vitest'

const listed = vi.hoisted(() => vi.fn())
const activity = vi.hoisted(() => vi.fn())
const counted = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn(async () => ({})))
const links = vi.hoisted(() => vi.fn())
const SEES = vi.hoisted(() => ({ hiddenFolderIds: ['f-closed'], reader: { kind: 'member', userId: 'me' } }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('@/lib/annotations/project-repository', () => ({ countProjectAnnotations: counted }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocuments: listed }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: links }))
vi.mock('./service', () => ({ projectOverviewReader: async () => SEES }))

import { getProjectStanding } from './project-standing'

const session = { organizationId: 'org-1', userId: 'me' } as never
const doc = (id: string, createdBy: string, at: string) => ({ id, filename: `${id}.pdf`, displayName: null, createdBy, createdAt: new Date(at) })

beforeEach(() => {
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({ p1: '2026-12-05T00:00:00.000Z' })
  listed.mockReset().mockResolvedValue([])
  links.mockReset().mockResolvedValue(new Map())
  counted.mockReset().mockResolvedValue(0)
})

describe('what is new and open for the person who opens a project', () => {
  test('new is what someone else added since this person last wrote here', async () => {
    listed.mockResolvedValue([doc('theirs', 'other', '2026-12-06T00:00:00Z'), doc('mine', 'me', '2026-12-06T00:00:00Z'), doc('old', 'other', '2026-12-01T00:00:00Z')])
    expect(await getProjectStanding(session, 'p1')).toMatchObject({ newDocuments: [{ id: 'theirs', name: 'theirs.pdf' }], moreNew: false })
  })

  test('a revision that was replaced since is left out, as the Ablage leaves it out', async () => {
    listed.mockResolvedValue([doc('index-b', 'other', '2026-12-07T00:00:00Z'), doc('index-a', 'other', '2026-12-06T00:00:00Z')])
    links.mockResolvedValue(new Map([['index-a', { supersededBy: { id: 'index-b' } }]]))
    expect((await getProjectStanding(session, 'p1')).newDocuments.map((d) => d.id)).toEqual(['index-b'])
  })

  test('a full page of new files says there are more', async () => {
    listed.mockResolvedValue(Array.from({ length: 20 }, (_, i) => doc(`d${i}`, 'other', '2026-12-06T00:00:00Z')))
    expect((await getProjectStanding(session, 'p1')).moreNew).toBe(true)
  })

  test('a person who never wrote here has nothing new, and no list is read for it', async () => {
    activity.mockResolvedValue({})
    expect((await getProjectStanding(session, 'p1')).newDocuments).toEqual([])
    expect(listed).not.toHaveBeenCalled()
  })

  test('both read what the Ablage shows this person: nothing binned, archived or in a closed folder', async () => {
    counted.mockResolvedValue(2)
    expect((await getProjectStanding(session, 'p1')).yourPoints).toBe(2)
    expect(listed).toHaveBeenCalledWith('p1', 'org-1', { ...SEES, limit: 20 })
    expect(counted).toHaveBeenCalledWith('org-1', 'p1', { ...SEES, statuses: ['open'], assigneeUserId: 'me' })
  })

  test('nobody without access to the project reads it', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getProjectStanding(session, 'p1')).rejects.toThrow('denied')
    expect(counted).not.toHaveBeenCalled()
  })
})

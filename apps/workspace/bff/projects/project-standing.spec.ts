import { beforeEach, describe, expect, test, vi } from 'vitest'

const listed = vi.hoisted(() => vi.fn())
const activity = vi.hoisted(() => vi.fn())
const counted = vi.hoisted(() => vi.fn())
const handedOver = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn(async () => ({})))
const links = vi.hoisted(() => vi.fn())
const SEES = vi.hoisted(() => ({ hiddenFolderIds: ['f-closed'], reader: { kind: 'member', userId: 'me' } }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('@/lib/annotations/project-repository', () => ({ countProjectAnnotations: counted }))
vi.mock('@/lib/project-issues/repository', () => ({ countProjectIssues: handedOver }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocumentsAddedSince: listed }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: links }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: async () => 'Europe/Vienna' }))
vi.mock('./overview-reader', () => ({ projectOverviewReader: async () => SEES }))

import { projectShelf } from '@/lib/documents/shelf'
import { getProjectStanding } from './project-standing'

const session = { organizationId: 'org-1', userId: 'me' } as never
const doc = (id: string) => ({ id, filename: `${id}.pdf`, displayName: null })

beforeEach(() => {
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({ p1: '2026-12-05T00:00:00.000Z' })
  listed.mockReset().mockResolvedValue([])
  links.mockReset().mockResolvedValue(new Map())
  counted.mockReset().mockResolvedValue(0)
  handedOver.mockReset().mockResolvedValue(0)
})

describe('what is new and open for the person who opens a project', () => {
  test('new is what someone else added since this person last wrote here, asked of the database so own uploads crowd nothing out', async () => {
    listed.mockResolvedValue([doc('theirs')])
    expect(await getProjectStanding(session, 'p1')).toMatchObject({ newDocuments: [{ id: 'theirs', name: 'theirs.pdf' }], moreNew: false })
    expect(listed).toHaveBeenCalledWith('p1', 'org-1', { ...SEES, since: new Date('2026-12-05T00:00:00.000Z'), notBy: 'me', limit: 60 })
  })

  test('a revision that was replaced since is left out, as the Ablage leaves it out', async () => {
    listed.mockResolvedValue([doc('index-b'), doc('index-a')])
    links.mockResolvedValue(new Map([['index-a', { supersededBy: { id: 'index-b' } }]]))
    expect((await getProjectStanding(session, 'p1')).newDocuments.map((d) => d.id)).toEqual(['index-b'])
  })

  test('exactly as many as the menu names is no "more", one beyond it is', async () => {
    const added = (length: number) => Array.from({ length }, (_, i) => doc(`d${i}`))
    listed.mockResolvedValue(added(20))
    expect(await getProjectStanding(session, 'p1')).toMatchObject({ moreNew: false, newDocuments: { length: 20 } })
    listed.mockResolvedValue(added(21))
    expect(await getProjectStanding(session, 'p1')).toMatchObject({ moreNew: true, newDocuments: { length: 20 } })
  })

  test('replaced revisions take no place in the menu and do not count as "more"', async () => {
    listed.mockResolvedValue(Array.from({ length: 21 }, (_, i) => doc(`d${i}`)))
    links.mockResolvedValue(new Map([['d3', { supersededBy: { id: 'd2' } }]]))
    const standing = await getProjectStanding(session, 'p1')
    expect(standing).toMatchObject({ moreNew: false, newDocuments: { length: 20 } })
    expect(standing.newDocuments.map((d) => d.id)).toContain('d20')
  })

  test('the new documents and the points still show when the revisions cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listed.mockResolvedValue([doc('theirs')])
    counted.mockResolvedValue(2)
    links.mockRejectedValue(new Error('down'))
    expect(await getProjectStanding(session, 'p1')).toMatchObject({ newDocuments: [{ id: 'theirs' }], yourPoints: 2 })
  })

  test('a person who never wrote here has nothing new, and no list is read for it', async () => {
    activity.mockResolvedValue({})
    expect((await getProjectStanding(session, 'p1')).newDocuments).toEqual([])
    expect(listed).not.toHaveBeenCalled()
  })

  test('the points are this person’s own open ones, on documents they may see', async () => {
    counted.mockResolvedValue(2)
    expect((await getProjectStanding(session, 'p1')).yourPoints).toBe(2)
    expect(counted).toHaveBeenCalledWith('org-1', [projectShelf('p1')], { ...SEES, statuses: ['open'], assigneeUserId: 'me', due: null })
  })

  test('answers handed over to this person count beside the points on documents', async () => {
    counted.mockResolvedValue(2)
    handedOver.mockResolvedValue(3)
    expect((await getProjectStanding(session, 'p1')).yourPoints).toBe(5)
    expect(handedOver).toHaveBeenCalledWith('org-1', ['p1'], { assigneeUserId: 'me', due: null })
  })

  test('overdue are the ones whose date is before the office’s today, not the server’s', async () => {
    counted.mockImplementation(async (_org, _shelves, { due }) => (due ? 1 : 2))
    handedOver.mockImplementation(async (_org, _projects, { due }) => (due ? 1 : 3))
    expect(await getProjectStanding(session, 'p1', new Date('2026-12-30T23:30:00Z'))).toMatchObject({ yourPoints: 5, yourOverduePoints: 2 })
    expect(handedOver).toHaveBeenCalledWith('org-1', ['p1'], { assigneeUserId: 'me', due: { before: '2026-12-31' } })
  })

  test('nobody without access to the project reads it', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getProjectStanding(session, 'p1')).rejects.toThrow('denied')
    expect(counted).not.toHaveBeenCalled()
    expect(handedOver).not.toHaveBeenCalled()
  })
})

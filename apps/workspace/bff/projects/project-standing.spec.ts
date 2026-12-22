import { beforeEach, describe, expect, test, vi } from 'vitest'

const listed = vi.hoisted(() => vi.fn())
const activity = vi.hoisted(() => vi.fn())
const marks = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('@/lib/annotations/project-marks', () => ({ listProjectAnnotations: marks }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: async () => 'Europe/Vienna' }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocuments: listed }))
vi.mock('./service', () => ({ projectOverviewReader: async () => ({ hiddenFolderIds: ['f-closed'], reader: { kind: 'member', userId: 'me' } }) }))

import { getProjectStanding } from './project-standing'

const session = { organizationId: 'org-1', userId: 'me' } as never
const NOW = new Date('2026-12-10T10:00:00Z')
const doc = (id: string, createdBy: string, at: string) => ({ id, filename: `${id}.pdf`, displayName: null, createdBy, createdAt: new Date(at) })
const mark = (id: string, dueOn: string | null, assigneeUserId: string | null = null) => ({
  id, documentId: 'd1', documentName: 'Plan', body: id, dueOn, assigneeUserId, assigneeName: assigneeUserId && 'Name',
})

beforeEach(() => {
  listed.mockReset().mockResolvedValue([])
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({})
  marks.mockReset().mockResolvedValue({ marks: [], issues: [] })
})

describe('where a project stands for the person who opens it', () => {
  test('new is what someone else added since this person last wrote here', async () => {
    activity.mockResolvedValue({ p1: '2026-12-05T00:00:00.000Z' })
    listed.mockResolvedValue([doc('theirs', 'other', '2026-12-06T00:00:00Z'), doc('mine', 'me', '2026-12-06T00:00:00Z'), doc('old', 'other', '2026-12-01T00:00:00Z')])
    const standing = await getProjectStanding(session, 'p1', NOW)
    expect(standing.documents.map((d) => d.isNew)).toEqual([true, false, false])
  })

  test('a person who never wrote here has nothing marked new', async () => {
    listed.mockResolvedValue([doc('theirs', 'other', '2026-12-06T00:00:00Z')])
    expect((await getProjectStanding(session, 'p1', NOW)).documents[0]!.isNew).toBe(false)
  })

  test('the points of this person come first, none twice, three at most', async () => {
    const own = mark('own', '2026-12-20', 'me')
    marks.mockImplementation(async (_s: unknown, _p: unknown, query: { assignee?: string }) => ({
      marks: query.assignee ? [own] : [mark('late', '2026-12-09'), mark('today', '2026-12-10'), own, mark('none', null)],
      issues: [],
    }))
    const { points } = await getProjectStanding(session, 'p1', NOW)
    expect(points.map((p) => p.id)).toEqual(['own', 'late', 'today'])
    expect(points.map((p) => p.overdue)).toEqual([false, true, false])
    expect(points[0]!.assignee).toBe('you')
  })

  test('a point handed over from a chat stands among the others by its date, on no document', async () => {
    const { documentId: _d, documentName: _n, ...issue } = mark('handed', '2026-12-11', 'me')
    marks.mockImplementation(async (_s: unknown, _p: unknown, query: { assignee?: string }) => ({
      marks: query.assignee ? [mark('later', '2026-12-20', 'me')] : [mark('none', null)],
      issues: [issue],
    }))
    const { points } = await getProjectStanding(session, 'p1', NOW)
    expect(points.map((p) => [p.id, p.document?.id ?? null, p.assignee])).toEqual([
      ['handed', null, 'you'],
      ['later', 'd1', 'you'],
      ['none', 'd1', null],
    ])
  })

  test('the documents are the ones the Ablage lists for this person: nothing binned, archived or in a closed folder', async () => {
    await getProjectStanding(session, 'p1', NOW)
    expect(listed).toHaveBeenCalledWith('p1', 'org-1', { hiddenFolderIds: ['f-closed'], reader: { kind: 'member', userId: 'me' }, limit: 3 })
  })

  test('nobody without access to the project reads it', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getProjectStanding(session, 'p1', NOW)).rejects.toThrow('denied')
    expect(marks).not.toHaveBeenCalled()
  })
})

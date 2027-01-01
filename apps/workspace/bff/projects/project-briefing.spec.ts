import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ activity: vi.fn(), team: vi.fn(), documents: vi.fn(), links: vi.fn(), folders: vi.fn(), browse: vi.fn(), request: vi.fn(), project: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({})) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true, isFileServerEnabled: () => true }))
vi.mock('@/lib/conversations/repository', () => ({ writingSpanInProject: mocks.activity }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocuments: mocks.documents }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: mocks.links }))
vi.mock('@/lib/file-server/browse', () => ({ browseServer: mocks.browse }))
vi.mock('@/lib/file-server/folder-request', () => ({ folderRequestOf: mocks.request }))
vi.mock('@/lib/file-server/reach', () => ({ foldersFor: mocks.folders }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: async () => new Map([['anna', { email: 'anna@office.example' }]]) }))
vi.mock('./overview-reader', () => ({ projectOverviewReader: async () => ({ hiddenFolderIds: ['closed'], reader: 'me' }) }))
vi.mock('./repository', () => ({ findProjectInOrg: mocks.project }))
vi.mock('./project-team', () => ({ loadProjectTeam: mocks.team }))

import { getProjectBriefing, needsBriefing, newestOnce } from './project-briefing'

const session = { organizationId: 'org', userId: 'me' } as never
const NOW = new Date('2026-12-31T12:00:00Z')
const member = (userId: string, name: string, leads = false) => ({ userId, name, leads, since: null })
const row = (id: string, createdBy = 'anna') => ({ id, createdBy, filename: `${id}.pdf`, displayName: null, createdAt: NOW })
const named = async () => {
  const briefing = await getProjectBriefing(session, 'p1')
  return briefing?.kind === 'files' ? briefing.files.map(({ name }) => name) : briefing
}

beforeEach(() => {
  mocks.activity.mockResolvedValue(null)
  mocks.project.mockResolvedValue({ id: 'p1', name: 'Schulzubau', createdBy: 'anna' })
  mocks.team.mockResolvedValue([member('me', 'Clara'), member('bert', 'Bert'), member('anna', 'Anna', true)])
  mocks.documents.mockResolvedValue([])
  mocks.links.mockResolvedValue(new Map())
  mocks.request.mockResolvedValue(null)
  mocks.folders.mockResolvedValue([])
  mocks.browse.mockReset()
})

describe('who is briefed', () => {
  it.each([
    ['never wrote in the project', null, true],
    ['began to write in it this week', { first: '2026-12-29', last: '2026-12-31' }, true],
    ['was away for two weeks', { first: '2026-10-01', last: '2026-12-10' }, true],
    ['works in it', { first: '2026-10-01', last: '2026-12-20' }, false],
  ])('decides for whoever %s', async (_, wrote, briefed) => {
    mocks.activity.mockResolvedValue(wrote && { first: new Date(wrote.first), last: new Date(wrote.last) })
    expect(await needsBriefing(session, 'p1', NOW)).toBe(briefed)
  })
})

describe('the newest files of a project', () => {
  it('are those others filed that this person may see, without replaced revisions', async () => {
    mocks.documents.mockResolvedValue([row('mine', 'me'), row('plan'), row('old'), row('note')])
    mocks.links.mockResolvedValue(new Map([['old', { supersededBy: { id: 'plan' } }]]))
    expect(await named()).toEqual(['plan.pdf', 'note.pdf'])
    expect(mocks.documents).toHaveBeenCalledWith('p1', 'org', expect.objectContaining({ hiddenFolderIds: ['closed'], reader: 'me' }))
  })

  it('stand in one list with those on the office’s server, each led to where it lies', async () => {
    mocks.folders.mockResolvedValue([{}])
    mocks.documents.mockResolvedValue([row('note')])
    mocks.browse.mockResolvedValue({ entries: [{ path: '/server/WHA/Pläne/EG.pdf', modified: '2027-01-02T08:00:00Z' }] })
    expect(await getProjectBriefing(session, 'p1')).toEqual({ kind: 'files', files: [{ name: 'EG.pdf', href: '/app/projects/p1/files/server/WHA/Pl%C3%A4ne/EG.pdf', at: '2027-01-02T08:00:00Z' }, expect.objectContaining({ name: 'note.pdf' })] })
  })

  it('are at most three, and one plan under two names stands there once', () => {
    const files = ['GR_EG_IndexB_from-mail.pdf', 'GR_EG_IndexB.pdf', 'Notiz.txt', 'LG12_GR_EG_IndexB.pdf', 'GR_EG_IndexC.pdf', 'GR_OG_IndexB.pdf'].map((name) => ({ name, href: name, at: '2026-12-29' }))
    expect(newestOnce(files).map(({ name }) => name)).toEqual(['GR_EG_IndexB_from-mail.pdf', 'Notiz.txt', 'GR_EG_IndexC.pdf'])
  })
})

describe('a project without files', () => {
  it('offers to ask for the folder it lacks', async () => {
    const folder = { asked: false, askedOf: ['Anna'] }
    mocks.request.mockResolvedValue(folder)
    expect(await getProjectBriefing(session, 'p1')).toEqual({ kind: 'folder', projectId: 'p1', folder })
  })

  it('else names who leads it, or everybody on it where nobody leads', async () => {
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ kind: 'ask', projectName: 'Schulzubau', areLeads: true, toAsk: [{ name: 'Anna', email: 'anna@office.example' }] })
    mocks.team.mockResolvedValue([member('me', 'Clara'), member('bert', 'Bert')])
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ areLeads: false, toAsk: [{ name: 'Bert' }] })
  })

  it('asks the person who set it up for its documents, not to introduce themselves to a colleague', async () => {
    mocks.project.mockResolvedValue({ id: 'p1', name: 'Schulzubau', createdBy: 'me' })
    expect(await getProjectBriefing(session, 'p1')).toEqual({ kind: 'documents', projectId: 'p1' })
  })

  it('is not claimed where only the reader filed something, or where the server does not answer', async () => {
    mocks.documents.mockResolvedValue([row('mine', 'me')])
    expect(await getProjectBriefing(session, 'p1')).toBeNull()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.documents.mockResolvedValue([])
    mocks.folders.mockResolvedValue([{}])
    mocks.browse.mockRejectedValue(new Error('too slow'))
    expect(await getProjectBriefing(session, 'p1')).toBeNull()
  })
})

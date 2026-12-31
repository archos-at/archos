import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ activity: vi.fn(), team: vi.fn(), documents: vi.fn(), links: vi.fn(), folders: vi.fn(), browse: vi.fn(), request: vi.fn(), decisions: vi.fn(), access: vi.fn(async () => ({})) }))
vi.mock('@/i18n/server', () => ({ getLocale: async () => 'en' }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: mocks.access }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true, isDecisionLogEnabled: () => true, isFileServerEnabled: () => true }))
vi.mock('@/lib/conversations/repository', () => ({ writingSpanInProject: mocks.activity }))
vi.mock('@/lib/documents/repository', () => ({ listProjectDocuments: mocks.documents }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: mocks.links }))
vi.mock('@/lib/file-server/browse', () => ({ browseServer: mocks.browse }))
vi.mock('@/lib/file-server/folder-request', () => ({ folderRequestOf: mocks.request }))
vi.mock('@/lib/file-server/reach', () => ({ foldersFor: mocks.folders }))
vi.mock('@/lib/project-decisions/reading', () => ({ listDecisions: mocks.decisions }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: async () => new Map([['anna', { email: 'anna@office.example' }]]) }))
vi.mock('./overview-reader', () => ({ projectOverviewReader: async () => ({ hiddenFolderIds: ['closed'], reader: 'me' }) }))
vi.mock('./repository', () => ({ findProjectInOrg: async () => ({ id: 'p1', name: 'Schulzubau', profile: { facts: { project_phase: { value: 'construction' } } } }) }))
vi.mock('./project-team', () => ({ loadProjectTeam: mocks.team }))

import { getBriefedServer, getProjectBriefing, needsBriefing, openingWords } from './project-briefing'

const session = { organizationId: 'org', userId: 'me' } as never
const NOW = new Date('2026-12-31T12:00:00Z')
const member = (userId: string, name: string, leads = false) => ({ userId, name, leads, since: null })
const row = (id: string, createdBy = 'anna') => ({ id, createdBy, filename: `${id}.pdf`, displayName: null, createdAt: NOW })

beforeEach(() => {
  mocks.activity.mockResolvedValue(null)
  mocks.team.mockResolvedValue([member('me', 'Clara'), member('bert', 'Bert'), member('anna', 'Anna', true)])
  mocks.documents.mockResolvedValue([])
  mocks.links.mockResolvedValue(new Map())
  mocks.decisions.mockResolvedValue({ decisions: [] })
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

describe('what the briefing says', () => {
  it('names who leads the project, and everybody else on it where nobody leads', async () => {
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ areLeads: true, toAsk: [{ name: 'Anna', email: 'anna@office.example' }] })
    mocks.team.mockResolvedValue([member('me', 'Clara'), member('bert', 'Bert')])
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ areLeads: false, toAsk: [{ name: 'Bert' }] })
  })

  it('says the phase in the language of the reader', async () => {
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ projectName: 'Schulzubau', phase: 'Construction' })
  })

  it('names the newest documents this person may see, without replaced revisions', async () => {
    mocks.documents.mockResolvedValue([row('c'), row('b'), row('note')])
    mocks.links.mockResolvedValue(new Map([['b', { supersededBy: { id: 'c' } }]]))
    expect((await getProjectBriefing(session, 'p1')).documents?.map(({ name }) => name)).toEqual(['c.pdf', 'note.pdf'])
    expect(mocks.documents).toHaveBeenCalledWith('p1', 'org', expect.objectContaining({ hiddenFolderIds: ['closed'], reader: 'me' }))
  })

  it('leaves out what the reader filed, and says nothing of documents where nobody else filed any', async () => {
    mocks.documents.mockResolvedValue([row('mine', 'me'), row('hers')])
    expect((await getProjectBriefing(session, 'p1')).documents?.map(({ name }) => name)).toEqual(['hers.pdf'])
    mocks.documents.mockResolvedValue([row('mine', 'me')])
    expect((await getProjectBriefing(session, 'p1')).documents).toBeNull()
    mocks.documents.mockResolvedValue([])
    expect((await getProjectBriefing(session, 'p1')).documents).toEqual([])
  })

  it('still says the rest when one part cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.decisions.mockRejectedValue(new Error('down'))
    expect(await getProjectBriefing(session, 'p1')).toMatchObject({ decisions: [], toAsk: [{ name: 'Anna' }] })
  })
})

describe('the newest files on the office’s server', () => {
  it('asks no server for a project without a folder', async () => {
    expect(await getBriefedServer(session, 'p1')).toBeNull()
    expect(mocks.browse).not.toHaveBeenCalled()
  })

  it('leads to each file where it lies and says how it begins', async () => {
    mocks.folders.mockResolvedValue([{}])
    const path = '/server/WHA/Pläne/EG.pdf'
    mocks.browse.mockImplementation(async (_session, _project, { how }: { how: string }) => (how === 'list' ? { entries: [{ path, modified: '2026-12-18' }] } : { files: [{ path, text: [{ text: 'Grundriss EG\n Index C' }] }] }))
    const file = { name: 'EG.pdf', href: '/app/projects/p1/files/server/WHA/Pl%C3%A4ne/EG.pdf', at: '2026-12-18' }
    expect(await getBriefedServer(session, 'p1')).toEqual({ files: [{ ...file, begins: 'Grundriss EG Index C' }] })
  })

  it('still leads to a file whose text cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.folders.mockResolvedValue([{}])
    mocks.browse.mockImplementation(async (_session, _project, { how }: { how: string }) => {
      if (how === 'read') throw new Error('too slow')
      return { entries: [{ path: '/server/WHA/EG.pdf' }] }
    })
    expect(await getBriefedServer(session, 'p1')).toMatchObject({ files: [{ name: 'EG.pdf', begins: null }] })
  })
})

describe('how a file begins', () => {
  it('is a line of words, cut between two of them', () => {
    expect(openingWords('  Besprechung\n\nmit der Direktion ')).toBe('Besprechung mit der Direktion')
    const cut = openingWords('Fluchtweg aus dem Turnsaal '.repeat(40))
    expect(cut).toMatch(/(Fluchtweg|aus|dem|Turnsaal) …$/)
  })

  it('is nothing for a page of numbers or an empty one', () => {
    expect(openingWords('12.5 | 33.0 | 47.1 | 8.25')).toBeNull()
    expect(openingWords('   ')).toBeNull()
  })
})

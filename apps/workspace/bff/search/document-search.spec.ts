/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const repository = vi.hoisted(() => ({
  searchDocumentPage: vi.fn(),
  documentFacetCounts: vi.fn(),
  countDocumentsWithoutDetails: vi.fn(),
  findsSupersededDocument: vi.fn(),
  readReferenceSubject: vi.fn(),
  listCandidateDocuments: vi.fn(),
}))
vi.mock('./document-repository', async (importOriginal) => ({
  contentKey: (await importOriginal<typeof import('./document-repository')>()).contentKey,
  ...repository,
}))
const firstSteps = vi.hoisted(() => ({ countDocumentsStillReading: vi.fn(), listDocumentNameWords: vi.fn(), reachesPlanNumbers: vi.fn() }))
vi.mock('./first-steps-repository', () => firstSteps)
const officeServer = vi.hoisted(() => ({ projectsOnServer: vi.fn(async (): Promise<object[]> => []) }))
vi.mock('@/lib/file-server/office-search', () => officeServer)
const providers = vi.hoisted(() => ({
  searchAnnotations: vi.fn(),
  searchFolders: vi.fn(),
  searchProjects: vi.fn(),
  searchConversations: vi.fn(),
  searchDecisions: vi.fn(),
}))
vi.mock('./providers', () => providers)
vi.mock('@/lib/documents/shown-revision-links', () => ({ newestRevisions: vi.fn().mockResolvedValue(new Map()) }))
vi.mock('./reach', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./reach')>()),
  reachFor: vi.fn(),
}))
vi.mock('./shelf-projection', () => ({ refreshStaleShelves: vi.fn().mockResolvedValue({ building: ['office_shelf'] }) }))
const mails = vi.hoisted(() => ({ mailThreadsOfDocuments: vi.fn() }))
vi.mock('@/lib/mail-thread/document-threads', () => mails)
vi.mock('@/lib/sharing/directory', () => ({
  resolvePeople: vi.fn().mockResolvedValue(new Map([['user_1', { userId: 'user_1', name: 'Lena Huber' }]])),
  loadOrganizationDirectory: vi.fn().mockResolvedValue(
    new Map([
      ['user_1', { userId: 'user_1', name: 'Lena Huber' }],
      ['user_2', { userId: 'user_2', name: 'Thomas Baumeister' }],
    ])
  ),
}))
vi.mock('@/lib/documents/semantic-search', () => ({
  BACKEND_SEARCH_MAX_COLLECTIONS: 500,
  ...(() => {
    const fetchGroupedSemanticHits = vi.fn()
    return {
      fetchGroupedSemanticHits,
      fetchGroupedSemanticSearch: vi.fn(async (...args: unknown[]) => ({ hits: await fetchGroupedSemanticHits(...args), passageLimitReached: false })),
    }
  })(),
}))

import { UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Project } from '@/lib/db/schema/projects'
import { fetchGroupedSemanticHits, fetchGroupedSemanticSearch } from '@/lib/documents/semantic-search'
import {
  contentPrefilter,
  documentOrder,
  encodeSearchCursor,
  runSearch,
  runTimedSearch,
} from './document-search'
import type { DocumentSearchRow } from './document-repository'
import { newestRevisions } from '@/lib/documents/shown-revision-links'
import { reachFor, type SearchReach } from './reach'

const session = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const PROJECT = '11111111-1111-4111-8111-111111111111'

const reach: SearchReach = {
  organizationId: 'org_1',
  userId: 'user_1',
  scope: { kind: 'office' },
  projects: [
    {
      project: { id: PROJECT, name: 'Hubergasse 14', collectionName: 'proj_a' } as Project,
      hiddenFolderIds: [],
      collections: ['proj_a'],
      reviewsQuarantine: false,
    },
  ],
  officeShelf: { collection: 'office_org_1', reviewsQuarantine: false },
  folderIds: null,
}

const row = (overrides: Partial<DocumentSearchRow> = {}): DocumentSearchRow => ({
  id: 'd1',
  filename: 'bsk.pdf',
  displayName: 'Brandschutzkonzept',
  scope: 'project',
  projectId: PROJECT,
  projectName: 'Hubergasse 14',
  folderId: null,
  folderName: null,
  folderPath: '',
  collectionName: 'proj_a',
  status: 'completed',
  contentType: 'application/pdf',
  createdAt: new Date('2026-10-20T08:00:00Z'),
  createdBy: 'user_1',
  authoredBy: 'user',
  documentType: 'fire_safety_concept',
  title: 'Brandschutzkonzept',
  planNumber: null,
  planIndex: null,
  planDate: null,
  scale: null,
  documentDate: '2025-02-01',
  pageCount: 24,
  pagesNotRead: 0,
  superseded: false,
  changedFacts: [],
  municipality: 'Wien',
  author: null,
  matchedName: false,
  matchedReading: true,
  matchedContentKey: true,
  similarOnly: false,
  pageIcon: null,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(reachFor).mockResolvedValue(reach)
  repository.searchDocumentPage.mockResolvedValue({ rows: [row()], total: 1 })
  repository.documentFacetCounts.mockResolvedValue({
    documentType: [{ value: 'fire_safety_concept', count: 1 }],
    project: [{ value: PROJECT, count: 1 }],
    status: [{ value: 'completed', count: 1 }, { value: 'failed', count: 2 }, { value: 'COMPLETED', count: 1 }],
    cites: [{ value: 'norm:önorm b 1600', count: 1 }],
  })
  repository.countDocumentsWithoutDetails.mockResolvedValue(4)
  mails.mailThreadsOfDocuments.mockResolvedValue(new Map())
  firstSteps.countDocumentsStillReading.mockResolvedValue(0)
  firstSteps.listDocumentNameWords.mockResolvedValue([])
  firstSteps.reachesPlanNumbers.mockResolvedValue(false)
  for (const provider of Object.values(providers)) provider.mockResolvedValue({ hits: [], total: 0 })
  providers.searchProjects.mockReturnValue({ hits: [], total: 0 })
})

describe('runSearch', () => {
  it('says on a hit that a newer state was read, and puts that one first', async () => {
    const newest = { id: 'c', filename: 'c.pdf', index: 'C', standing: 'open' as const, steps: 1 }
    repository.searchDocumentPage.mockResolvedValue({ rows: [row({ id: 'a' }), row({ id: 'c' })], total: 2 })
    vi.mocked(newestRevisions).mockResolvedValue(new Map([['a', newest]]))
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])

    const { sections } = await runSearch(session, {}, { text: 'Dachdraufsicht' })

    expect(sections.document?.hits.map(({ id, newest }) => [id, newest?.index])).toEqual([['c', undefined], ['a', 'C']])
  })

  it('narrows annotations through their document and sets aside the kinds a document filter cannot narrow', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    repository.listCandidateDocuments.mockResolvedValue([{ id: 'd1', filename: 'bsk.pdf' }])
    const filters = { documentTypes: ['submission_drawing' as const], planNumber: 'EP-0' }

    const answer = await runSearch(session, {}, { text: 'Brandschutz', filters })

    expect(answer.setAside).toEqual({ decision: 'document_filters', folder: 'document_filters', project: 'document_filters', conversation: 'document_filters' })
    expect(Object.keys(answer.sections).sort()).toEqual(['annotation', 'document'])
    expect(providers.searchFolders).not.toHaveBeenCalled()
    expect(providers.searchProjects).not.toHaveBeenCalled()
    expect(providers.searchConversations).not.toHaveBeenCalled()
    expect(providers.searchAnnotations.mock.calls[0][3]).toEqual({ filters, citedBy: null, citing: null })
    expect(repository.searchDocumentPage.mock.calls[0][1].filters).toEqual(filters)
  })

  it('sets aside the documents and the other kinds while an annotation filter is set, and drops their facets', async () => {
    const answer = await runSearch(session, {}, { text: 'Tür', annotationFilters: { assignedToMe: true } })

    expect(answer.setAside).toEqual({
      document: 'annotation_filters',
      decision: 'annotation_filters',
      folder: 'annotation_filters',
      project: 'annotation_filters',
      conversation: 'annotation_filters',
    })
    expect(Object.keys(answer.sections)).toEqual(['annotation'])
    expect(answer.facets).toBeNull()
    expect(repository.searchDocumentPage).not.toHaveBeenCalled()
  })

  it('sets nothing aside for a project filter, which narrows every kind, nor names a kind it would not have searched', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    repository.listCandidateDocuments.mockResolvedValue([{ id: 'd1', filename: 'bsk.pdf' }])
    expect((await runSearch(session, {}, { text: 'Brandschutz', filters: { projectIds: [PROJECT], includeArchived: true } })).setAside).toEqual({})
    expect(providers.searchFolders).toHaveBeenCalled()
    expect((await runSearch(session, {}, { filters: { currentOnly: true } })).setAside).toEqual({})
  })

  it('finds no annotation when a reference filter names a document out of reach', async () => {
    repository.readReferenceSubject.mockResolvedValue(null)
    const answer = await runSearch(session, {}, { text: 'Tür', kinds: ['annotation'], filters: { citedBy: '22222222-2222-4222-8222-222222222222' } })
    expect(providers.searchAnnotations).not.toHaveBeenCalled()
    expect(answer.sections.annotation).toEqual({ hits: [], total: 0, totalIsLowerBound: false, nextCursor: null })
  })

  it('joins content passages to the rows by collection and file name, and says what matched', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'bsk.pdf', collection: 'proj_a', snippet: 'Fluchtweglänge max. 40 m', page_number: 7, score: 0.8, rank: 0 },
    ])

    const answer = await runSearch(session, {}, { text: 'Fluchtweg', kinds: ['document'] })

    expect(fetchGroupedSemanticHits).toHaveBeenCalledWith('org_1', ['proj_a', 'office_org_1'], 'Fluchtweg', 20, 400, { purpose: 'workspace_search' })
    expect(repository.listCandidateDocuments).not.toHaveBeenCalled()
    const query = repository.searchDocumentPage.mock.calls[0][1]
    expect(query.text).toMatchObject({ text: 'Fluchtweg', query: 'Fluchtweg', nameTerms: ['Fluchtweg'], contentKeys: ['proj_a\u001fbsk.pdf'], contentIds: [''] })
    expect(repository.searchDocumentPage.mock.calls[0][2]).toEqual({ sort: 'relevance', dir: 'desc', limit: 25, offset: 0 })
    const [hit] = answer.sections.document?.hits ?? []
    expect(hit.passage).toEqual({ text: 'Fluchtweglänge max. 40 m', page: 7 })
    expect(hit.matchedOn).toEqual(['reading', 'content'])
    expect(hit.uploadedBy).toBe('Lena Huber')
    expect(answer.building).toEqual(['office_shelf'])
  })

  it('names the icon of a page that has one, and nothing for any other file', async () => {
    repository.searchDocumentPage.mockResolvedValue({ rows: [row({ filename: 'Jour fixe.md', pageIcon: '📋' }), row({ id: 'd2' })], total: 2, similar: 0 })
    const answer = await runSearch(session, {}, { text: 'Jour', kinds: ['document'] })
    const [page, drawing] = answer.sections.document?.hits ?? []
    expect(page.pageIcon).toBe('📋')
    expect(drawing).not.toHaveProperty('pageIcon')
  })

  it('says which Markdown files are pages: not what the agent filed, and not a mail', async () => {
    const markdown = { filename: 'Protokoll.md', contentType: 'text/markdown' }
    repository.searchDocumentPage.mockResolvedValue({
      rows: [row({ ...markdown, id: 'page' }), row({ ...markdown, id: 'report', authoredBy: 'agent' }), row({ ...markdown, id: 'mail' }), row({ id: 'plan' })],
      total: 4,
      similar: 0,
    })
    mails.mailThreadsOfDocuments.mockResolvedValue(new Map([['mail', { entryCount: 1, lastEntryAt: null }]]))
    const answer = await runSearch(session, {}, { kinds: ['document'] })
    expect(answer.sections.document?.hits.map(({ id, isPage }) => [id, isPage])).toEqual([
      ['page', true],
      ['report', false],
      ['mail', false],
      ['plan', false],
    ])
    expect(mails.mailThreadsOfDocuments).toHaveBeenCalledWith('org_1', ['page', 'mail'])
  })

  it('reads *.ifc as the file-type filter alone: no text, newest first, only documents, and says so', async () => {
    const answer = await runSearch(session, {}, { text: '*.ifc' })

    const [, query, page] = repository.searchDocumentPage.mock.calls[0]
    expect(query.filters).toEqual({ fileTypes: ['ifc'] })
    expect(query.text).toBeNull()
    expect(page).toMatchObject({ sort: 'added', dir: 'desc' })
    expect(fetchGroupedSemanticHits).not.toHaveBeenCalled()
    expect(providers.searchFolders).not.toHaveBeenCalled()
    expect(providers.searchConversations).not.toHaveBeenCalled()
    expect(answer.understood).toEqual({ parts: [{ kind: 'fileType', token: '*.ifc', value: 'ifc' }], terms: [] })
  })

  it('leaves out what an exclusion names even with no text to search, and a typed type never widens the body’s', async () => {
    await runSearch(session, {}, { text: '*.pdf -Entwurf -*.dwg', kinds: ['document'] })
    const [, query] = repository.searchDocumentPage.mock.calls[0]
    expect(query.text).toBeNull()
    expect(query.leaveOut).toEqual({ words: ['Entwurf'], fileTypes: ['dwg'] })
    expect(query.filters.fileTypes).toEqual(['pdf'])

    await runSearch(session, {}, { text: '*.ifc', kinds: ['document'], filters: { fileTypes: ['pdf'] } })
    expect(repository.searchDocumentPage.mock.calls[1][1].filters.fileTypes).toEqual(['none-of'])
    await runSearch(session, {}, { text: '*.pdf', kinds: ['document'], filters: { fileTypes: ['pdf', 'dwg'] } })
    expect(repository.searchDocumentPage.mock.calls[2][1].filters.fileTypes).toEqual(['pdf'])
  })

  it('reads "von" before a member as the uploader and searches the rest of the words', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    repository.listCandidateDocuments.mockResolvedValue([{ id: 'd1', filename: 'bsk.pdf' }])

    const answer = await runSearch(session, {}, { text: 'Grundriss von Thomas', kinds: ['document'] })

    const [, query] = repository.searchDocumentPage.mock.calls[0]
    expect(query.filters.uploadedBy).toEqual(['user_2'])
    expect(query.text.text).toBe('Grundriss')
    expect(answer.understood?.parts).toEqual([{ kind: 'uploader', token: 'von Thomas', value: 'Thomas Baumeister' }])
  })

  it('counts days back on the office’s calendar, reads "me" as the caller, and answers the days', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-17T22:30:00Z'), toFake: ['Date'] })
    try {
      const mine = { uploaded: { from: '-7d' }, uploadedBy: ['me'] }
      const answer = await runSearch(session, {}, { kinds: ['document'], filters: mine })
      expect(repository.searchDocumentPage.mock.calls[0][1].filters).toMatchObject({ uploaded: { from: '2026-10-11' }, uploadedBy: [session.userId] })
      expect(answer.days).toEqual({ uploaded: { from: '2026-10-11' } })
      expect(await runSearch(session, {}, { kinds: ['document'], filters: { uploaded: { from: '2026-10-01' } } })).not.toHaveProperty('days')
    } finally {
      vi.useRealTimers()
    }
  })

  it('narrows to a project named in the text, and keeps a name no project has as words', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    repository.listCandidateDocuments.mockResolvedValue([{ id: 'd1', filename: 'bsk.pdf' }])

    const named = await runSearch(session, {}, { text: 'projekt:hubergasse Statik', kinds: ['document'] })
    expect(repository.searchDocumentPage.mock.calls[0][1].filters.projectIds).toEqual([PROJECT])
    expect(repository.searchDocumentPage.mock.calls[0][1].text.text).toBe('Statik')
    expect(named.understood?.parts).toEqual([{ kind: 'project', token: 'projekt:hubergasse', value: 'Hubergasse 14' }])

    await runSearch(session, {}, { text: 'projekt:nirgendwo Statik', kinds: ['document'] })
    expect(repository.searchDocumentPage.mock.calls[1][1].filters.projectIds).toBeUndefined()
    expect(repository.searchDocumentPage.mock.calls[1][1].text.text).toBe('Statik nirgendwo')
  })

  it('keeps a passage only when it holds the quoted phrase and none of the left-out words, and passes the near-in-meaning ones apart', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'a.pdf', collection: 'proj_a', document_id: 'da', snippet: 'Die Fluchtweg-Länge beträgt 40 m', page_number: 1, score: 0.9, rank: 0 },
      { file_name: 'b.pdf', collection: 'proj_a', document_id: 'db', snippet: 'Fluchtweglänge im Entwurf', page_number: 1, score: 0.8, rank: 1 },
      { file_name: 'c.pdf', collection: 'proj_a', document_id: 'dc', snippet: 'Rettungsweg', page_number: 1, score: 0.5, rank: 2, lexical: false },
      { file_name: 'd.pdf', collection: 'proj_a', document_id: 'dd', snippet: 'Länge des Fluchtwegs 30 m', page_number: 1, score: 0.4, rank: 3, lexical: false },
    ])
    repository.searchDocumentPage.mockResolvedValue({ rows: [row()], total: 3, similar: 1 })

    const answer = await runSearch(session, {}, { text: '"Fluchtweg Länge" -Entwurf', kinds: ['document'] })

    const [, query] = repository.searchDocumentPage.mock.calls[0]
    expect(query.text).toMatchObject({ phrases: ['Fluchtweg Länge'], contentIds: ['da'] })
    expect(query.leaveOut).toEqual({ words: ['Entwurf'], fileTypes: [] })
    expect(query.text.similarIds ?? []).toEqual([])
    expect(answer.sections.document?.similar).toBe(1)
  })

  it('passes the hits only near in meaning apart, so the ranking puts them last and the count names them', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'a.pdf', collection: 'proj_a', document_id: 'da', snippet: 'Brandschutzkonzept', page_number: 1, score: 0.9, rank: 0 },
      { file_name: 'c.pdf', collection: 'proj_a', document_id: 'dc', snippet: 'Brandabschnitte', page_number: 1, score: 0.5, rank: 1, lexical: false },
    ])
    await runSearch(session, {}, { text: 'Brandschutzkonzept', kinds: ['document'] })
    const [, query] = repository.searchDocumentPage.mock.calls[0]
    expect(query.text).toMatchObject({ contentIds: ['da', 'dc'], similarIds: ['dc'] })
  })

  it('says a passage matched by meaning alone when the content search found none of the words in it', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'bsk.pdf', collection: 'proj_a', snippet: 'Reisekostenabrechnung', page_number: 1, score: 0.4, rank: 0, lexical: false },
    ])
    repository.searchDocumentPage.mockResolvedValue({ rows: [row({ matchedReading: false })], total: 1 })

    const answer = await runSearch(session, {}, { text: 'Rechnung', kinds: ['document'] })

    expect(answer.sections.document?.hits[0].matchedOn).toEqual(['meaning'])
  })

  it('joins a hit that names its document by its id, whatever the file is called now', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'old-name.pdf', collection: 'proj_a', snippet: 'Auflage 3', page_number: 2, score: 0.7, rank: 0, document_id: 'd1' },
    ])

    const answer = await runSearch(session, {}, { text: 'Auflage', kinds: ['document'] })

    expect(repository.searchDocumentPage.mock.calls[0][1].text.contentIds).toEqual(['d1'])
    expect(answer.sections.document?.hits[0].passage).toEqual({ text: 'Auflage 3', page: 2 })
  })

  it('never hands a passage to another document, nor a person\'s passage to a machine-written row of the same name', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'bsk.pdf', collection: 'proj_a', snippet: 'of R', page_number: 3, score: 0.9, rank: 0, document_id: 'other' },
      { file_name: 'bericht.pdf', collection: 'proj_a', snippet: 'of a person', page_number: 1, score: 0.8, rank: 1 },
    ])
    repository.searchDocumentPage.mockResolvedValue({
      rows: [row(), row({ id: 'm1', filename: 'bericht.pdf', authoredBy: 'agent', matchedContentKey: false })],
      total: 2,
    })

    const answer = await runSearch(session, {}, { text: 'Bericht', kinds: ['document'] })

    expect(answer.sections.document?.hits.map((hit) => hit.passage)).toEqual([null, null])
    expect(repository.searchDocumentPage.mock.calls[0][1].text).toMatchObject({
      contentKeys: ['', 'proj_a\u001fbericht.pdf'],
      contentIds: ['other', ''],
    })
  })

  it('hands a passage without a document id to neither of two same-named documents the name alone cannot tell apart', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'Plan.pdf', collection: 'proj_a', snippet: 'Brandabschnitt', page_number: 2, score: 0.9, rank: 0 },
    ])
    repository.searchDocumentPage.mockResolvedValue({
      rows: [
        row({ id: 'entwurf', filename: 'Plan.pdf', folderId: 'f-entwurf', matchedContentKey: false }),
        row({ id: 'einreichung', filename: 'Plan.pdf', folderId: 'f-einreichung', matchedContentKey: false }),
      ],
      total: 2,
    })

    const answer = await runSearch(session, {}, { text: 'Brandabschnitt', kinds: ['document'] })

    expect(answer.sections.document?.hits.map((hit) => hit.passage)).toEqual([null, null])
  })

  it('hands each of two same-named documents the passage its own id names', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([
      { file_name: 'Plan.pdf', collection: 'proj_a', snippet: 'Entwurf', page_number: 1, score: 0.9, rank: 0, document_id: 'entwurf' },
      { file_name: 'Plan.pdf', collection: 'proj_a', snippet: 'Einreichung', page_number: 4, score: 0.8, rank: 1, document_id: 'einreichung' },
    ])
    repository.searchDocumentPage.mockResolvedValue({
      rows: [row({ id: 'einreichung', filename: 'Plan.pdf' }), row({ id: 'entwurf', filename: 'Plan.pdf' })],
      total: 2,
    })

    const answer = await runSearch(session, {}, { text: 'Plan', kinds: ['document'] })

    expect(answer.sections.document?.hits.map((hit) => [hit.id, hit.passage?.text])).toEqual([
      ['einreichung', 'Einreichung'],
      ['entwurf', 'Entwurf'],
    ])
  })

  it('cuts every kind to the projects a projectIds filter names, and leaves the office shelf out', async () => {
    const other = { ...reach.projects[0], project: { ...reach.projects[0].project, id: 'p-other' } }
    vi.mocked(reachFor).mockResolvedValue({ ...reach, projects: [...reach.projects, other] })
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    repository.listCandidateDocuments.mockResolvedValue([{ id: 'd1', filename: 'bsk.pdf' }])

    await runSearch(session, {}, { text: 'Einreichung', filters: { projectIds: [PROJECT] } })

    const narrowed = providers.searchFolders.mock.calls[0][0] as SearchReach
    expect(narrowed.projects.map((reached) => reached.project.id)).toEqual([PROJECT])
    expect(narrowed.officeShelf).toBeNull()
    expect(narrowed.narrowedToProjects).toBe(true)
    expect((repository.searchDocumentPage.mock.calls[0][0] as SearchReach).officeShelf).toBeNull()
  })

  it('still answers from names and the reading when the content search is down, and says the total may be more', async () => {
    vi.mocked(fetchGroupedSemanticHits).mockRejectedValue(new UpstreamError('down'))

    const answer = await runSearch(session, {}, { text: 'Fluchtweg', kinds: ['document'] })

    expect(answer.sections.document?.total).toBe(1)
    expect(answer.sections.document?.totalIsLowerBound).toBe(true)
    expect(answer).toMatchObject({ contentPartial: true, contentFailed: true })
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])
    expect(await runSearch(session, {}, { text: 'Fluchtweg', kinds: ['document'] })).not.toHaveProperty('contentFailed')
  })

  it('says the total may be more once one project’s content search stopped at its last file', async () => {
    const passages = (count: number) =>
      Array.from({ length: count }, (_, n) => ({ file_name: `${n}.pdf`, collection: 'proj_a', snippet: 'Fluchtweg', page_number: 1, score: 0.8, rank: n }))
    const lowerBound = async (count: number) => {
      vi.mocked(fetchGroupedSemanticHits).mockResolvedValue(passages(count))
      return (await runSearch(session, {}, { text: 'Fluchtweg', kinds: ['document'] })).sections.document?.totalIsLowerBound
    }

    expect(await lowerBound(20)).toBe(true)
    expect(await lowerBound(19)).toBe(false)
  })

  it('says the total may be more when few files own every passage the search read', async () => {
    vi.mocked(fetchGroupedSemanticSearch).mockResolvedValueOnce({ hits: [], passageLimitReached: true })

    const answer = await runSearch(session, {}, { text: 'Fluchtweg', kinds: ['document'] })

    expect(answer.sections.document?.totalIsLowerBound).toBe(true)
  })

  it('passes on that a provider stopped counting, and offers the hits after the counted ones', async () => {
    providers.searchAnnotations.mockResolvedValue({ hits: Array.from({ length: 100 }, () => ({ kind: 'annotation' })), total: 1001, totalIsLowerBound: true })

    const cursor = encodeSearchCursor('annotation', 900)
    const { sections } = await runSearch(session, {}, { kinds: ['annotation'], annotationFilters: {}, cursor, limit: 100 })

    expect(sections.annotation).toMatchObject({ total: 1001, totalIsLowerBound: true, nextCursor: encodeSearchCursor('annotation', 1000) })
  })

  it('labels facets: project names, reference spellings, statuses folded into their families', async () => {
    const answer = await runSearch(session, {}, { kinds: ['document'] })

    expect(answer.facets?.project).toEqual([{ value: PROJECT, label: 'Hubergasse 14', count: 1 }])
    expect(answer.facets?.cites).toEqual([{ value: 'norm:önorm b 1600', label: 'önorm b 1600', count: 1 }])
    expect(answer.facets?.state).toEqual([
      { value: 'readable', label: null, count: 2 },
      { value: 'failed', label: null, count: 2 },
    ])
  })

  it('says a superseded document was left out, asking what it contains again when nothing current matched', async () => {
    const currentOnly = { kinds: ['document' as const], facets: false, filters: { currentOnly: true } }
    repository.findsSupersededDocument.mockResolvedValueOnce(true)
    expect((await runSearch(session, {}, { ...currentOnly, text: 'EP-03' })).sections.document?.olderHidden).toBe(true)

    repository.searchDocumentPage.mockResolvedValueOnce({ rows: [], total: 0, similar: 0 })
    repository.listCandidateDocuments.mockResolvedValueOnce([])
    repository.findsSupersededDocument.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValueOnce([{ collection: 'proj_a', file_name: 'alt.pdf', document_id: 'old', snippet: 'Fluchtweg 38 m' } as never])
    const older = await runSearch(session, {}, { ...currentOnly, text: 'Fluchtweg' })
    expect(older.sections.document).toMatchObject({ total: 0, olderHidden: true })
    expect(repository.findsSupersededDocument.mock.lastCall?.[1].text.contentIds).toEqual(['old'])

    repository.findsSupersededDocument.mockClear()
    const everything = await runSearch(session, {}, { kinds: ['document'], text: 'EP-03', facets: false })
    expect(everything.sections.document).not.toHaveProperty('olderHidden')
    expect(repository.findsSupersededDocument).not.toHaveBeenCalled()
  })

  it('suggests a spelling only when nothing matched, and only one that finds something', async () => {
    const nothing = { rows: [], total: 0, similar: 0 }
    firstSteps.countDocumentsStillReading.mockResolvedValue(2)
    firstSteps.listDocumentNameWords.mockResolvedValue(['Brandschutzkonzept'])
    const ask = (text: string) => runSearch(session, {}, { kinds: ['document'], facets: false, text })

    repository.searchDocumentPage.mockReset().mockResolvedValueOnce(nothing).mockResolvedValueOnce({ ...nothing, total: 1 })
    expect(await ask('Brandschutzkonzpet')).toMatchObject({ suggestion: 'Brandschutzkonzept', stillReading: 2 })
    expect(firstSteps.listDocumentNameWords).toHaveBeenLastCalledWith(reach, {}, ['b'])

    repository.searchDocumentPage.mockReset().mockResolvedValue(nothing)
    expect(await ask('Brandschutzkonzpet')).not.toHaveProperty('suggestion')
    expect(await ask('"Brandschutzkonzpet"')).not.toHaveProperty('suggestion')

    firstSteps.listDocumentNameWords.mockClear()
    repository.searchDocumentPage.mockReset().mockResolvedValue({ rows: [row()], total: 1, similar: 0 })
    expect(await ask('Brandschutz')).not.toHaveProperty('suggestion')
    expect(firstSteps.listDocumentNameWords).not.toHaveBeenCalled()
  })

  it('says with an empty answer alone whether the documents carry plan numbers, and answers when that cannot be told', async () => {
    const ask = () => runSearch(session, {}, { kinds: ['document'], facets: false, text: 'Aufzug' })
    expect(await ask()).not.toHaveProperty('planNumbersKnown')
    expect(firstSteps.reachesPlanNumbers).not.toHaveBeenCalled()

    repository.searchDocumentPage.mockReset().mockResolvedValue({ rows: [], total: 0, similar: 0 })
    firstSteps.reachesPlanNumbers.mockResolvedValueOnce(true)
    expect(await ask()).toMatchObject({ planNumbersKnown: true })

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    firstSteps.reachesPlanNumbers.mockRejectedValueOnce(new Error('timeout'))
    expect(await ask()).toMatchObject({ planNumbersKnown: false })
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('says of how many projects the files on the office’s server were left out, where documents are searched by words', async () => {
    officeServer.projectsOnServer.mockResolvedValue([{}, {}])
    const ask = (body: object) => runSearch(session, {}, { kinds: ['document'], facets: false, ...body })
    expect(await ask({ text: 'Aufzug' })).toMatchObject({ projectsOnServer: 2 })
    expect(await ask({ text: 'Aufzug', kinds: ['decision'] })).not.toHaveProperty('projectsOnServer')
    expect(await ask({})).not.toHaveProperty('projectsOnServer')
    officeServer.projectsOnServer.mockReset().mockResolvedValue([])
    expect(await ask({ text: 'Aufzug' })).not.toHaveProperty('projectsOnServer')
  })

  it('asks for no name words for a long text that finds nothing, and suggests nothing', async () => {
    repository.searchDocumentPage.mockReset().mockResolvedValue({ rows: [], total: 0, similar: 0 })
    const text = 'Brandschutzkonzpet für das Wohnhaus mit acht Wohnungen in der Hubergasse'
    expect(await runSearch(session, {}, { kinds: ['document'], facets: false, text })).not.toHaveProperty('suggestion')
    expect(firstSteps.listDocumentNameWords).not.toHaveBeenCalled()
  })

  it('answers without the count of files still being read when counting them fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    firstSteps.countDocumentsStillReading.mockRejectedValue(new Error('timeout'))
    const answer = await runSearch(session, {}, { kinds: ['document'], facets: false, text: 'Brandschutz' })
    expect(answer.sections.document?.total).toBe(1)
    expect(answer.stillReading).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('still being read'), expect.any(Error))
    warn.mockRestore()
  })

  it('hands the project the reader is in to every kind it orders, and leaves the scope alone', async () => {
    await runSearch(session, {}, { text: 'Brandschutz', nearProjectId: PROJECT })
    expect(repository.searchDocumentPage).toHaveBeenLastCalledWith(reach, expect.anything(), expect.objectContaining({ nearProjectId: PROJECT }))
    for (const provider of [providers.searchFolders, providers.searchAnnotations, providers.searchConversations, providers.searchDecisions]) {
      expect(provider.mock.lastCall?.at(-1)).toMatchObject({ nearProjectId: PROJECT })
    }
  })

  it('says how many documents in scope the facets cannot count yet, and counts none without them', async () => {
    const counted = await runSearch(session, {}, { kinds: ['document'], filters: { includeArchived: true } })
    expect(counted.withoutDetails).toBe(4)
    expect(repository.countDocumentsWithoutDetails).toHaveBeenCalledWith(reach, true)

    repository.countDocumentsWithoutDetails.mockClear()
    const palette = await runSearch(session, {}, { kinds: ['document'], facets: false })
    expect(palette.withoutDetails).toBeNull()
    expect(repository.countDocumentsWithoutDetails).not.toHaveBeenCalled()
  })

  it('answers no documents when a citedBy document is out of reach, without running the query', async () => {
    repository.readReferenceSubject.mockResolvedValue(null)
    const answer = await runSearch(session, {}, { kinds: ['document'], filters: { citedBy: '22222222-2222-4222-8222-222222222222' } })
    expect(answer.sections.document?.hits).toEqual([])
    expect(repository.searchDocumentPage).not.toHaveBeenCalled()
  })

  it('turns a citedBy document into the drawing numbers and types it references', async () => {
    repository.readReferenceSubject.mockResolvedValue({
      planNumberKey: null,
      documentType: 'permit',
      referenceTokens: ['plan:ep-05', 'norm:önorm b 1600', 'document:fire_safety_concept'],
    })
    await runSearch(session, {}, { kinds: ['document'], filters: { citedBy: '22222222-2222-4222-8222-222222222222' } })
    expect(repository.searchDocumentPage.mock.calls[0][1].citedBy).toEqual({ planKeys: ['ep05'], documentTypes: ['fire_safety_concept'] })
  })

  it('asks the other kinds only for words, shows a preview of each beside the documents, and pages one kind alone', async () => {
    providers.searchFolders.mockResolvedValue({ hits: [{ kind: 'folder', id: 'f1' }], total: 12 })
    vi.mocked(fetchGroupedSemanticHits).mockResolvedValue([])

    const all = await runSearch(session, {}, { text: 'Einreichung' })
    expect(providers.searchFolders).toHaveBeenCalledWith(reach, 'Einreichung', { limit: 5, offset: 0 })
    expect(all.sections.folder?.nextCursor).toBe(encodeSearchCursor('folder', 1))

    await runSearch(session, {}, { text: 'Einreichung', kinds: ['folder'], cursor: encodeSearchCursor('folder', 5) })
    expect(providers.searchFolders).toHaveBeenLastCalledWith(reach, 'Einreichung', { limit: 25, offset: 5 })

    await runSearch(session, {}, { kinds: ['folder'] })
    expect(providers.searchFolders).toHaveBeenCalledTimes(2)
  })
})

describe('runTimedSearch', () => {
  it('spends nothing on content without text', async () => {
    const { timing } = await runTimedSearch(session, {}, { kinds: ['document'] })
    expect(fetchGroupedSemanticHits).not.toHaveBeenCalled()
    expect(timing.contentMs).toBe(0)
  })
})

describe('documentOrder', () => {
  it('ranks by relevance with text, newest first without, and reads names and numbers ascending', () => {
    expect(documentOrder({ text: 'x' })).toEqual({ sort: 'relevance', dir: 'desc' })
    expect(documentOrder({})).toEqual({ sort: 'added', dir: 'desc' })
    expect(documentOrder({ sort: 'relevance' })).toEqual({ sort: 'added', dir: 'desc' })
    expect(documentOrder({ sort: 'plan_number' })).toEqual({ sort: 'plan_number', dir: 'asc' })
    expect(documentOrder({ sort: 'plan_date', dir: 'asc' })).toEqual({ sort: 'plan_date', dir: 'asc' })
  })
})

describe('contentPrefilter', () => {
  const base = { text: null, citedBy: null, citing: null }

  it('narrows the content search to the filtered documents when they are few', async () => {
    repository.listCandidateDocuments.mockResolvedValue([
      { id: 'd1', filename: null },
      { id: 'd2', filename: null },
    ])
    expect(await contentPrefilter(reach, { ...base, filters: { documentTypes: ['permit'] } })).toEqual({
      filters: { document_ids: ['d1', 'd2'] },
    })
  })

  it('names the uploads by file name too, for their passages that carry no document id', async () => {
    repository.listCandidateDocuments.mockResolvedValue([
      { id: 'd1', filename: 'Screenshot 2026-08-28 175733.png' },
      { id: 'd2', filename: 'sample.pdf' },
      { id: 'd3', filename: 'sample.pdf' },
      { id: 'd4', filename: null },
    ])
    expect(await contentPrefilter(reach, { ...base, filters: { currentOnly: true } })).toEqual({
      filters: { document_ids: ['d1', 'd2', 'd3', 'd4'], file_names: ['Screenshot 2026-08-28 175733.png', 'sample.pdf'] },
    })
  })

  it('narrows by the payload when the filtered documents are too many to name, and skips a search none can match', async () => {
    repository.listCandidateDocuments.mockResolvedValue(Array.from({ length: 1001 }, (_, i) => ({ id: `d${i}`, filename: null })))
    expect(
      await contentPrefilter(reach, { ...base, filters: { documentTypes: ['permit'], cites: ['ÖNORM B 1600'], currentOnly: true } })
    ).toEqual({ filters: { reading_types: ['permit'], refers_to: ['ÖNORM B 1600'] } })

    repository.listCandidateDocuments.mockResolvedValue([])
    expect(await contentPrefilter(reach, { ...base, filters: { planNumber: 'XX-99' } })).toBeNull()
  })

  it('does not narrow a search without filters', async () => {
    expect(await contentPrefilter(reach, { ...base, filters: { includeArchived: true } })).toEqual({ filters: undefined })
    expect(repository.listCandidateDocuments).not.toHaveBeenCalled()
  })
})

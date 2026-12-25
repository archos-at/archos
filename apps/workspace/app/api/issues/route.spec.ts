import { onAPage } from '@/lib/annotations/anchor-facts'
/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'a@example.test',
    name: 'Anna Berger',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn(), getProjectFolderAccess: vi.fn(), getRestrictedFolderIds: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn() }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/Vienna') }))
vi.mock('@/lib/inbox/inbox-lanes', () => ({ countRequestsAcross: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/project-issues/service', () => ({ issuesOfViewableProjects: vi.fn() }))
vi.mock('@/lib/project-issues/repository', () => ({ countProjectIssues: vi.fn() }))
vi.mock('@/lib/annotations/project-repository', () => ({
  countProjectAnnotations: vi.fn(),
  listProjectAnnotationPage: vi.fn(),
  selectionReachesRestrictedDocuments: vi.fn(),
}))

import { ForbiddenError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getProjectFolderAccess, getRestrictedFolderIds } from '@/lib/authz/folder-access'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { memberReader, REVIEWER_READER } from '@/lib/documents/document-reader'
import { OFFICE_SHELF, projectShelf } from '@/lib/documents/shelf'
import { countRequestsAcross } from '@/lib/inbox/inbox-lanes'
import { findProjectInOrg } from '@/lib/projects/repository'
import { listProjects } from '@/lib/projects/service'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { countProjectIssues } from '@/lib/project-issues/repository'
import { issuesOfViewableProjects } from '@/lib/project-issues/service'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { AnnotationRequestError, listProjectAnnotations } from '@/lib/annotations/client'
import { encodeProjectMarkCursor } from '@/lib/annotations/project-marks'
import {
  countProjectAnnotations,
  listProjectAnnotationPage,
  selectionReachesRestrictedDocuments,
  type ProjectAnnotationPage,
  type ProjectAnnotationRecord,
} from '@/lib/annotations/project-repository'
import { PROJECT_PROTOCOL_MAX_MARKS, projectProtocolHref } from '@/lib/annotations/project-types'
import { expectRegistered } from '@/test-utils/audit'
import { GET as list } from './route'
import { GET as exportProtocol } from '../projects/[id]/annotations/export/route'
import { noRoundFacts } from '@/lib/annotations/round-facts'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>

const PROJECT = '11111111-1111-4111-8111-111111111111'
const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222'

const ROUTES: Array<{ pattern: RegExp; handler: Handler }> = [
  { pattern: /^\/api\/issues()$/, handler: list },
  { pattern: /^\/api\/projects\/([^/]+)\/annotations\/export$/, handler: exportProtocol },
]

const run = async (path: string, init?: RequestInit) => {
  const url = new URL(path, 'https://grid.test')
  const route = ROUTES.find((entry) => entry.pattern.test(url.pathname))
  if (!route) throw new Error(`no route for ${url.pathname}`)
  const id = decodeURIComponent((route.pattern.exec(url.pathname) as RegExpExecArray)[1])
  return route.handler(new Request(url, init), { params: Promise.resolve({ id }) })
}

const DOC_A = '00000000-0000-4000-8000-00000000000a'
const DOC_B = '00000000-0000-4000-8000-00000000000b'

const doc = (id: string, filename: string): Document =>
  ({
    id,
    organizationId: 'org_1',
    scope: 'project',
    projectId: PROJECT,
    filename,
    displayName: null,
    publishedVersionId: `ver_${id}`,
  }) as Partial<Document> as Document

const DOCS: Record<string, Document> = { [DOC_A]: doc(DOC_A, 'Grundriss EG.pdf'), [DOC_B]: doc(DOC_B, 'Schnitt A-A.pdf') }

const record = (documentId: string, number: number, extra: Partial<ProjectAnnotationRecord> = {}): ProjectAnnotationRecord => ({
  ...noRoundFacts(),
  ...onAPage(),
  id: `ann_${documentId.slice(-1)}_${number}`,
  organizationId: 'org_1',
  documentId,
  versionId: `ver_${documentId}`,
  number,
  page: 1,
  shape: 'point',
  x: 0.5,
  y: 0.5,
  w: null,
  h: null,
  points: null,
  reading: null,
  kind: 'defect',
  body: `Punkt ${number}`,
  basis: null,
  finding: null,
  findingGroupId: null,
  findingSubject: null,
  setAsideReason: null,
  setAsideNote: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  dueOn: null,
  createdBy: 'user_1',
  createdAt: new Date('2026-10-01T08:00:00Z'),
  updatedAt: new Date('2026-10-01T08:00:00Z'),
  acceptedBy: null,
  acceptedAt: null,
  closedBy: null,
  closedAt: null,
  delegatedBy: null,
  delegatedAt: null,
  carriedFromId: null,
  mentions: [],
  revisionNumber: 1,
  replies: [],
  document: DOCS[documentId],
  ...extra,
})

const page = (records: ProjectAnnotationRecord[], next: ProjectAnnotationPage['next'] = null): ProjectAnnotationPage => ({
  records,
  next,
})

const READER = { kind: 'projects', userId: 'user_1', reviewedProjectIds: [], reviewsOfficeShelf: false }
const ON_PROJECT = [projectShelf(PROJECT)]
const NOTHING_WAITING = { reviews: 0, taskRuns: 0, otherRequests: 0 }

const folderAccess = (hiddenFolderIds: string[]) =>
  ({ hiddenFolderIds: new Set(hiddenFolderIds), clearedRestrictedCollections: [] }) as unknown as Awaited<ReturnType<typeof getProjectFolderAccess>>

const projectRow = (id: string, name: string) =>
  ({ id, name, collectionName: `proj_${id}` }) as Awaited<ReturnType<typeof listProjects>>[number]

let writable = new Set<string>([DOC_A])

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-17T23:30:00Z'))
  writable = new Set([DOC_A])
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>)
  vi.mocked(getProjectFolderAccess).mockResolvedValue(folderAccess(['folder_closed']))
  vi.mocked(getRestrictedFolderIds).mockResolvedValue(['folder_restricted'])
  vi.mocked(selectionReachesRestrictedDocuments).mockResolvedValue(false)
  vi.mocked(shelfReaderFor).mockResolvedValue(memberReader('user_1'))
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id, intent) => {
    if (intent === 'write' && !writable.has(id)) throw new ForbiddenError()
    return DOCS[id]
  })
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(
    new Map([['user_2', { userId: 'user_2', email: null, name: 'Jakob Huber', profilePictureUrl: null }]])
  )
  vi.mocked(findProjectInOrg).mockResolvedValue(projectRow(PROJECT, 'Wohnhaus Lend'))
  vi.mocked(listProjectAnnotationPage).mockResolvedValue(page([]))
  vi.mocked(countProjectAnnotations).mockResolvedValue(0)
  vi.mocked(issuesOfViewableProjects).mockResolvedValue([])
  vi.mocked(countProjectIssues).mockResolvedValue(0)
  vi.mocked(countRequestsAcross).mockResolvedValue(NOTHING_WAITING)
})

afterEach(() => vi.useRealTimers())

const query = () => vi.mocked(listProjectAnnotationPage).mock.calls[0]?.[2]

describe('GET /api/issues for one project', () => {
  it('asks the project gate first, and lists nothing for a project the reader may not view', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new ForbiddenError())

    await expect(listProjectAnnotations(PROJECT, {}, { run })).rejects.toMatchObject({ status: 403 })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }), PROJECT, 'project:view')
    expect(listProjectAnnotationPage).not.toHaveBeenCalled()
  })

  it('reads with the reader’s own folders and screening reader, the office’s open marks by document', async () => {
    await listProjectAnnotations(PROJECT, {}, { run })

    expect(shelfReaderFor).toHaveBeenCalledWith(expect.anything(), { scope: 'project', projectId: PROJECT })
    expect(listProjectAnnotationPage).toHaveBeenCalledWith('org_1', ON_PROJECT, {
      reader: READER,
      hiddenFolderIds: ['folder_closed'],
      statuses: ['open'],
      assigneeUserId: null,
      due: null,
      since: null,
      order: 'document',
      cursor: null,
      limit: 50,
    })
  })

  it('turns the filters into statuses, the reader as Zuständige, and days on the office’s calendar', async () => {
    await listProjectAnnotations(PROJECT, { status: 'all-live', assignee: 'me', due: 'overdue', order: 'due' }, { run })
    expect(query()).toMatchObject({
      statuses: ['open', 'proposed'],
      assigneeUserId: 'user_1',
      due: { before: '2026-10-18' },
      order: 'due',
    })

    vi.mocked(listProjectAnnotationPage).mockClear()
    await listProjectAnnotations(PROJECT, { status: 'proposed', assignee: 'user_2', due: 'soon' }, { run })
    expect(query()).toMatchObject({
      statuses: ['proposed'],
      assigneeUserId: 'user_2',
      due: { from: '2026-10-18', through: '2026-10-25' },
    })
  })

  it('bounds a page: a size past the cap and an unknown filter are refused before anything is read', async () => {
    await expect(listProjectAnnotations(PROJECT, {}, { run, limit: 101 })).rejects.toMatchObject({ status: 400 })
    await expect(run('/api/issues?status=resolved')).resolves.toMatchObject({ status: 400 })
    await expect(run('/api/issues?due=later')).resolves.toMatchObject({ status: 400 })
    expect(listProjectAnnotationPage).not.toHaveBeenCalled()

    await listProjectAnnotations(PROJECT, {}, { run, limit: 100 })
    expect(query()).toMatchObject({ limit: 100 })
  })

  it('brings the points from chats with the first page only, under the same filters', async () => {
    const issue = {
      id: 'i1', projectId: PROJECT, number: 1, body: 'Fluchtweg', status: 'open' as const, assigneeUserId: null, assigneeName: null, dueOn: null,
      createdBy: 'anna', createdByName: 'Anna', createdAt: '2026-12-20T10:00:00.000Z', closedByName: null, closedAt: null,
    }
    vi.mocked(issuesOfViewableProjects).mockResolvedValue([issue])
    vi.mocked(countProjectIssues).mockResolvedValue(1)
    vi.mocked(countProjectAnnotations).mockResolvedValue(1)
    const next = { due: '9999-12-31', name: 'grundriss eg.pdf', documentId: DOC_A, number: 7 }
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(page([record(DOC_A, 7)], next))

    const first = await listProjectAnnotations(PROJECT, { assignee: 'someone' }, { run })
    expect(first.issues).toEqual([{ ...issue, projectName: 'Wohnhaus Lend' }])
    expect(first).toMatchObject({ total: 2 })
    expect(first).not.toHaveProperty('issuesNotListed')
    expect(issuesOfViewableProjects).toHaveBeenCalledWith(
      expect.anything(),
      [PROJECT],
      expect.objectContaining({ assigneeUserId: 'someone', statuses: ['open'] })
    )
    expect((await listProjectAnnotations(PROJECT, {}, { run, cursor: first.nextCursor })).issues).toEqual([])
    expect(issuesOfViewableProjects).toHaveBeenCalledTimes(1)
  })

  it('hands out an opaque cursor and takes back only its own', async () => {
    const next = { due: '9999-12-31', name: 'grundriss eg.pdf', documentId: DOC_A, number: 7 }
    vi.mocked(listProjectAnnotationPage).mockResolvedValueOnce(page([record(DOC_A, 7)], next))

    const first = await listProjectAnnotations(PROJECT, {}, { run })
    expect(first.nextCursor).toBe(encodeProjectMarkCursor(next))

    await listProjectAnnotations(PROJECT, {}, { run, cursor: first.nextCursor })
    expect(vi.mocked(listProjectAnnotationPage).mock.calls[1]?.[2]).toMatchObject({ cursor: next })

    const forged = Buffer.from(JSON.stringify({ u: 'x', n: 1 })).toString('base64url')
    const refused = listProjectAnnotations(PROJECT, {}, { run, cursor: forged })
    await expect(refused).rejects.toBeInstanceOf(AnnotationRequestError)
    await expect(refused).rejects.toMatchObject({ status: 400 })
  })

  it('says on the first page whether the whole selection quotes a document not every member may open', async () => {
    const next = { due: '9999-12-31', name: 'grundriss eg.pdf', documentId: DOC_A, number: 7 }
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(page([record(DOC_A, 7)], next))
    vi.mocked(selectionReachesRestrictedDocuments).mockResolvedValue(true)

    const first = await listProjectAnnotations(PROJECT, { assignee: 'me' }, { run })
    expect(first.restricted).toBe(true)
    expect(selectionReachesRestrictedDocuments).toHaveBeenCalledWith(
      'org_1',
      ON_PROJECT,
      expect.objectContaining({
        reader: READER,
        hiddenFolderIds: ['folder_closed'],
        assigneeUserId: 'user_1',
        restrictedFolderIds: ['folder_restricted'],
      })
    )
    const later = await listProjectAnnotations(PROJECT, { assignee: 'me' }, { run, cursor: first.nextCursor })
    expect(later.restricted).toBeUndefined()
    expect(selectionReachesRestrictedDocuments).toHaveBeenCalledTimes(1)
  })

  it('answers each row as its document’s list does, in the page’s order, with the document’s name', async () => {
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(
      page([
        record(DOC_A, 2, { assigneeUserId: 'user_2', dueOn: '2026-10-20' }),
        record(DOC_A, 5, { versionId: 'ver_old', revisionNumber: 1 }),
        record(DOC_B, 1),
      ])
    )

    const { marks, nextCursor } = await listProjectAnnotations(PROJECT, {}, { run })

    expect(nextCursor).toBeNull()
    expect(marks.map((mark) => [mark.documentName, mark.number])).toEqual([
      ['Grundriss EG.pdf', 2],
      ['Grundriss EG.pdf', 5],
      ['Schnitt A-A.pdf', 1],
    ])
    expect(marks[0]).toMatchObject({ assigneeName: 'Jakob Huber', dueOn: '2026-10-20', onCurrentRevision: true })
    expect(marks[1]).toMatchObject({ onCurrentRevision: false })
    expect(marks.map((mark) => mark.canEdit)).toEqual([true, true, false])
    expect(loadOrganizationDirectory).toHaveBeenCalledTimes(1)
  })
})

describe('GET /api/issues for every project the reader may open', () => {
  const mine = async (more = '') => {
    const response = await run(`/api/issues?assignee=me${more}`)
    expect(response.status).toBe(200)
    return response.json()
  }

  beforeEach(() => {
    vi.mocked(listProjects).mockResolvedValue([projectRow(PROJECT, 'Wohnhaus Lend'), projectRow(OTHER_PROJECT, 'Schule Nord')])
    vi.mocked(getProjectFolderAccess).mockImplementation(async (_session, projectId) => folderAccess([`closed_in_${projectId}`]))
    vi.mocked(shelfReaderFor).mockImplementation(async (_session, shelf) =>
      'projectId' in shelf && shelf.projectId === OTHER_PROJECT ? REVIEWER_READER : memberReader('user_1')
    )
  })

  it('reads the projects the person may open and the office shelf, less every folder closed to them, what is due first', async () => {
    await mine()
    expect(listProjectAnnotationPage).toHaveBeenCalledWith(
      'org_1',
      [projectShelf(PROJECT), projectShelf(OTHER_PROJECT), OFFICE_SHELF],
      expect.objectContaining({
        assigneeUserId: 'user_1',
        statuses: ['open'],
        order: 'due',
        hiddenFolderIds: [`closed_in_${PROJECT}`, `closed_in_${OTHER_PROJECT}`],
        reader: { kind: 'projects', userId: 'user_1', reviewedProjectIds: [OTHER_PROJECT], reviewsOfficeShelf: false },
      })
    )
    expect(issuesOfViewableProjects).toHaveBeenCalledWith(
      expect.anything(),
      [PROJECT, OTHER_PROJECT],
      expect.objectContaining({ assigneeUserId: 'user_1' })
    )
    expect(selectionReachesRestrictedDocuments).not.toHaveBeenCalled()
  })

  it('names each issue’s project and says how many there are', async () => {
    const elsewhere = { ...DOCS[DOC_B], projectId: OTHER_PROJECT }
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(page([record(DOC_A, 1), record(DOC_B, 1, { document: elsewhere })]))
    vi.mocked(countProjectAnnotations).mockResolvedValue(2)
    vi.mocked(countProjectIssues).mockResolvedValue(3)

    const answer = await mine()

    expect(answer.marks.map((mark: { projectName: string }) => mark.projectName)).toEqual(['Wohnhaus Lend', 'Schule Nord'])
    expect(answer).toMatchObject({ total: 5, issuesNotListed: 3 })
  })

  it('counts beside the person’s own issues what else waits for them, so an empty list is not read as nothing open', async () => {
    const waiting = { reviews: 2, taskRuns: 1, otherRequests: 0 }
    vi.mocked(countRequestsAcross).mockResolvedValue(waiting)

    expect(await mine()).toMatchObject({ marks: [], issues: [], total: 0, alsoWaiting: waiting })
    expect(countRequestsAcross).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }), undefined)

    vi.mocked(countRequestsAcross).mockClear()
    const everyone = await (await run('/api/issues')).json()
    expect(everyone).not.toHaveProperty('alsoWaiting')
    expect(countRequestsAcross).not.toHaveBeenCalled()
  })

  it('takes a day or days back, reads them on the office’s calendar and answers the day', async () => {
    expect(await mine('&since=-7d&status=all')).toMatchObject({ since: '2026-10-11' })
    expect(query()).toMatchObject({
      since: { day: '2026-10-11', timeZone: 'Europe/Vienna' },
      statuses: ['proposed', 'open', 'resolved', 'dismissed'],
    })
    expect(await mine('&since=2026-10-01')).toMatchObject({ since: '2026-10-01' })
    expect((await run('/api/issues?since=yesterday')).status).toBe(400)
    expect((await run('/api/issues?since=2026-02-31')).status).toBe(400)
  })
})

describe('GET /api/projects/[id]/annotations/export', () => {
  it('writes the marks the list shows, under a heading per document, and records the export', async () => {
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(
      page([record(DOC_A, 2, { body: 'Brandschutztür fehlt' }), record(DOC_B, 1, { body: 'Höhenkote prüfen' })])
    )

    const response = await run(projectProtocolHref(PROJECT, { assignee: 'me' }, 'md'))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('Open points – Wohnhaus Lend.md'))
    const text = await response.text()
    expect(text).toContain('## Grundriss EG.pdf')
    expect(text).toContain('Brandschutztür fehlt')
    expect(text.indexOf('Grundriss')).toBeLessThan(text.indexOf('Schnitt'))
    expect(text).toContain('Assignee: Anna Berger')
    expect(query()).toMatchObject({ assigneeUserId: 'user_1', order: 'document', limit: 100 })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'project.annotations.exported',
        targetType: 'project',
        targetId: PROJECT,
        metadata: expect.objectContaining({ format: 'md', assignee: 'me', documentCount: 2, markCount: 2 }),
      })
    )
    expectRegistered(vi.mocked(recordAuditEvent).mock.calls[0][0])
  })

  it('refuses a Protokoll past its bound rather than cutting it', async () => {
    const full = Array.from({ length: 100 }, (_, index) => record(DOC_A, index + 1))
    const cursor = { due: '9999-12-31', name: 'grundriss eg.pdf', documentId: DOC_A, number: 100 }
    vi.mocked(listProjectAnnotationPage).mockResolvedValue(page(full, cursor))

    const response = await run(projectProtocolHref(PROJECT, {}, 'pdf'))

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ details: { reason: 'too-many-marks' } })
    expect(vi.mocked(listProjectAnnotationPage).mock.calls).toHaveLength(PROJECT_PROTOCOL_MAX_MARKS / 100 + 1)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('is refused for a project the reader may not view, and records nothing', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new ForbiddenError())

    const response = await run(projectProtocolHref(PROJECT, {}, 'pdf'))

    expect(response.status).toBe(403)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

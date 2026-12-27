/**
 * @vitest-environment node
 *
 * A project's Offene Punkte (`listProjectAnnotationPage`) against a REAL
 * Postgres through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/annotations/project-repository.integration.spec.ts
 *
 * What it proves, each a claim about SQL a mocked handle cannot disagree with:
 *   - the marks of the project's documents the reader's listing would show,
 *     and no others: a held upload's only for its uploader (and a reviewer), an
 *     archived document's and a hidden folder's for nobody, another project's
 *     and another organization's never;
 *   - the status, the Zuständige and the Frist narrow it;
 *   - by document (its name case-folded) then number, or by Frist with the
 *     marks without one last; and the keyset pages chain to exactly the whole
 *     list in either order, with no row twice;
 *   - each row comes with its thread, its Fassung's number and its document;
 *   - `listIssues` without a project reads the projects the person may open and
 *     the office shelf, and never a closed project's or another office's issue.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { memberReader, REVIEWER_READER } from '@/lib/documents/document-reader'
import { projectShelf } from '@/lib/documents/shelf'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Project } from '@/lib/db/schema/projects'
import type { ProjectAnnotationPageQuery, ProjectAnnotationRecord } from './project-repository'

const mayOpen = vi.hoisted(() => ({ projects: [] as unknown[], closedFolderIds: [] as string[] }))
vi.mock('@/lib/projects/service', () => ({ listProjects: async () => mayOpen.projects }))
vi.mock('@/lib/authz/folder-access', () => ({
  getProjectFolderAccess: async () => ({ hiddenFolderIds: new Set(mayOpen.closedFolderIds), clearedRestrictedCollections: [] }),
}))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: async (session: { userId: string }) => ({ kind: 'member', userId: session.userId }),
}))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: async () => false }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: async () => new Map(), resolvePeople: async () => new Map() }))
vi.mock('@/lib/authz/platform', () => ({ hasPlatformPermission: async () => false, getPlatformOrganizationId: async () => null }))


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_open_points_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const READER = `user_open_points_${STAMP}`
const OTHER = `${READER}_other`

describe('the Offene Punkte suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('a project’s Offene Punkte against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let projects: typeof import('./project-repository')
  const ids = { project: '', other: '', folder: '', a: '', b: '', heldOwn: '', heldForeign: '', archived: '', closed: '', elsewhere: '' }

  const inOrg = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: READER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function project(organizationId: string, name: string): Promise<string> {
    return first(
      await withTenant({ organizationId, userId: READER }, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${organizationId}, ${name}, ${READER}, ${`proj_op_${name}_${STAMP}`}) returning id`)
      )
    )
  }

  async function document(
    projectId: string,
    filename: string,
    { createdBy = OTHER, status = 'completed', folderId = null }: { createdBy?: string; status?: string; folderId?: string | null } = {}
  ): Promise<string> {
    return first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome, folder_id)
          values (${ORG}, ${projectId}::uuid, 'project', ${filename}, gen_random_uuid(),
                  ${`proj_op_${projectId}`}, ${createdBy}, ${status}, ${status === 'completed' ? 'clean' : null},
                  ${folderId}::uuid) returning id`)
      )
    )
  }

  const mark = (extra: Partial<import('./repository').NewAnnotationValues> = {}) => ({
    page: 1,
    shape: 'point' as const,
    x: 0.5,
    y: 0.5,
    w: null,
    h: null,
    kind: 'hint' as const,
    body: 'Punkt',
    basis: null,
    assigneeUserId: null,
    dueOn: null,
    ...extra,
  })

  const insert = (documentId: string, marks = [mark()], authorKind: 'person' | 'piloti' = 'person') =>
    inOrg(() =>
      repo.insertDocumentAnnotations({ organizationId: ORG, documentId, versionId: null, authorKind, createdBy: READER, marks })
    )

  const read = (overrides: Partial<ProjectAnnotationPageQuery> = {}, organizationId = ORG) =>
    projects.listProjectAnnotationPage(organizationId, [projectShelf(ids.project)], {
      reader: memberReader(READER),
      hiddenFolderIds: [ids.folder],
      statuses: ['open'],
      order: 'document',
      cursor: null,
      limit: 100,
      ...overrides,
    })

  const label = (records: readonly ProjectAnnotationRecord[]) =>
    records.map((record) => `${record.document.filename}#${record.number}`)

  async function drain(overrides: Partial<ProjectAnnotationPageQuery>): Promise<string[]> {
    const rows: string[] = []
    let cursor: ProjectAnnotationPageQuery['cursor'] = null
    for (let guard = 0; guard < 20; guard += 1) {
      const page = await read({ ...overrides, cursor })
      rows.push(...label(page.records))
      if (!page.next) return rows
      cursor = page.next
    }
    throw new Error('the pages never ended')
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    projects = await import('./project-repository')

    ids.project = await project(ORG, 'Wohnbau')
    ids.other = await project(ORG, 'Nachbar')
    await project(OTHER_ORG, 'Fremd')
    ids.folder = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into project_folders (organization_id, project_id, name, path)
          values (${ORG}, ${ids.project}::uuid, 'Vertraulich', 'Vertraulich') returning id`)
      )
    )
    ids.a = await document(ids.project, 'a-Grundriss.pdf')
    ids.b = await document(ids.project, 'B-Schnitt.pdf')
    ids.heldOwn = await document(ids.project, 'held-own.pdf', { createdBy: READER, status: 'quarantined' })
    ids.heldForeign = await document(ids.project, 'held-foreign.pdf', { status: 'quarantined' })
    ids.archived = await document(ids.project, 'archived.pdf')
    ids.closed = await document(ids.project, 'closed.pdf', { folderId: ids.folder })
    ids.elsewhere = await document(ids.other, 'elsewhere.pdf')
    await inOrg(() => db.execute(sql`update documents set lifecycle = 'archived' where id = ${ids.archived}::uuid`))

    const [overdue] = await insert(ids.a, [
      mark({ body: 'Brandschutztür', assigneeUserId: READER, dueOn: '2026-10-10' }),
      mark({ body: 'Stiegenbreite', dueOn: '2026-10-20' }),
    ])
    await insert(ids.a, [mark({ body: 'Vorschlag' })], 'piloti')
    await insert(ids.b, [mark({ body: 'Höhenkote' }), mark({ body: 'Fensterteilung', dueOn: '2026-10-19' })])
    for (const id of [ids.heldOwn, ids.heldForeign, ids.archived, ids.closed, ids.elsewhere]) await insert(id)
    await inOrg(() =>
      repo.insertAnnotationReply({ organizationId: ORG, annotationId: overdue.id, authorKind: 'person', body: 'Erledige ich', createdBy: OTHER })
    )
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) {
        await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('lists what the reader’s Dateien would show: their own held upload, never another’s, an archived or a hidden one', async () => {
    const page = await read()
    expect(label(page.records)).toEqual([
      'a-Grundriss.pdf#1',
      'a-Grundriss.pdf#2',
      'B-Schnitt.pdf#1',
      'B-Schnitt.pdf#2',
      'held-own.pdf#1',
    ])
    expect(page.next).toBeNull()
  })

  it('shows a reviewer the held uploads too, and still not what the listing leaves out', async () => {
    const page = await read({ reader: REVIEWER_READER })
    expect(label(page.records)).toContain('held-foreign.pdf#1')
    expect(label(page.records)).not.toContain('archived.pdf#1')
    expect(label(page.records)).not.toContain('closed.pdf#1')
  })

  it('shows another member none of the held uploads', async () => {
    const page = await read({ reader: memberReader(`${READER}_third`) })
    expect(label(page.records).filter((row) => row.startsWith('held'))).toEqual([])
  })

  it('narrows by status, by Zuständige and by Frist', async () => {
    expect(label((await read({ statuses: ['proposed'] })).records)).toEqual(['a-Grundriss.pdf#3'])
    expect(label((await read({ statuses: ['open', 'proposed'] })).records).slice(0, 3)).toEqual([
      'a-Grundriss.pdf#1',
      'a-Grundriss.pdf#2',
      'a-Grundriss.pdf#3',
    ])
    expect(label((await read({ assigneeUserId: READER })).records)).toEqual(['a-Grundriss.pdf#1'])
    expect(label((await read({ due: { before: '2026-10-18' } })).records)).toEqual(['a-Grundriss.pdf#1'])
    expect(label((await read({ due: { from: '2026-10-18', through: '2026-10-25' } })).records)).toEqual([
      'a-Grundriss.pdf#2',
      'B-Schnitt.pdf#2',
    ])
  })

  it('narrows to the marks set on a view of a model', async () => {
    const [onView] = await insert(ids.b, [mark({ body: 'Sturz fehlt', anchor: 'view' })])
    expect(label((await read({ anchor: 'view' })).records)).toEqual(['B-Schnitt.pdf#3'])
    expect(label((await read({ anchor: 'view', reader: memberReader(`${READER}_third`), hiddenFolderIds: [] })).records)).toEqual(['B-Schnitt.pdf#3'])
    expect((await read({ anchor: 'view' }, OTHER_ORG)).records).toEqual([])
    await inOrg(() => db.execute(sql`delete from document_annotations where id = ${onView.id}::uuid`))
  })

  it('counts exactly what the list shows, for each reader', async () => {
    const count = (overrides: Partial<Parameters<typeof projects.countProjectAnnotations>[2]> = {}, organizationId = ORG) =>
      projects.countProjectAnnotations(organizationId, [projectShelf(ids.project)], {
        reader: memberReader(READER),
        hiddenFolderIds: [ids.folder],
        statuses: ['open'],
        ...overrides,
      })
    expect(await count()).toBe(5)
    expect(await count({ assigneeUserId: READER })).toBe(1)
    expect(await count({ reader: memberReader(`${READER}_third`) })).toBe(4)
    expect(await count({}, OTHER_ORG)).toBe(0)
  })

  it('tells what someone else added since: nothing of the reader’s own, held, archived, hidden, elsewhere or earlier', async () => {
    const { listProjectDocumentsAddedSince } = await import('@/lib/documents/repository')
    const added = (since: Date, limit = 5) =>
      listProjectDocumentsAddedSince(ids.project, ORG, {
        since,
        notBy: READER,
        reader: memberReader(READER),
        hiddenFolderIds: [ids.folder],
        limit,
      })
    const all = await added(new Date(0))
    expect(all.map((row) => row.filename)).toEqual(['B-Schnitt.pdf', 'a-Grundriss.pdf'])
    expect((await added(new Date(0), 1)).map((row) => row.filename)).toEqual(['B-Schnitt.pdf'])
    expect(await added(new Date(Date.now() + 60_000))).toEqual([])
  })

  it('orders by Frist with the marks that have none last, by document among equals', async () => {
    expect(label((await read({ order: 'due' })).records)).toEqual([
      'a-Grundriss.pdf#1',
      'B-Schnitt.pdf#2',
      'a-Grundriss.pdf#2',
      'B-Schnitt.pdf#1',
      'held-own.pdf#1',
    ])
  })

  it('chains its pages to exactly the whole list, in either order', async () => {
    for (const order of ['document', 'due'] as const) {
      const whole = label((await read({ order })).records)
      expect(await drain({ order, limit: 2 })).toEqual(whole)
      expect(await drain({ order, limit: 1 })).toEqual(whole)
    }
  })

  it('carries each mark’s thread and its document', async () => {
    const [mine] = (await read({ assigneeUserId: READER })).records
    expect(mine.replies.map((reply) => reply.body)).toEqual(['Erledige ich'])
    expect(mine.document).toMatchObject({ id: ids.a, filename: 'a-Grundriss.pdf', projectId: ids.project })
    expect(mine.revisionNumber).toBeNull()
  })

  it('says whether the whole selection quotes a document not every member may open', async () => {
    const reaches = (overrides: Partial<Parameters<typeof projects.selectionReachesRestrictedDocuments>[2]> = {}) =>
      inOrg(() =>
        projects.selectionReachesRestrictedDocuments(ORG, [projectShelf(ids.project)], {
          reader: memberReader(READER),
          hiddenFolderIds: [ids.folder],
          statuses: ['open'],
          restrictedFolderIds: [ids.folder],
          ...overrides,
        })
      )
    expect(await reaches()).toBe(true)
    expect(await reaches({ assigneeUserId: READER })).toBe(false)
    const third = { reader: memberReader(`${READER}_third`), hiddenFolderIds: [] }
    expect(await reaches(third)).toBe(true)
    expect(await reaches({ ...third, restrictedFolderIds: [] })).toBe(false)
  })

  describe('across projects', () => {
    const session = { organizationId: ORG, userId: READER, featureFlags: [], permissions: [] } as unknown as AuthorizedSession
    const places = { open: '', closed: '', foreign: '' }

    const listed = async (query: Record<string, string>) => {
      const { listIssues } = await import('./project-marks')
      const { issueListQuerySchema } = await import('./project-types')
      return inOrg(() => listIssues(session, issueListQuerySchema.parse(query)))
    }

    const handOver = (organizationId: string, projectId: string, body: string) =>
      withTenant({ organizationId, userId: READER }, () =>
        db.execute(sql`
          insert into project_issues (organization_id, project_id, number, body, assignee_user_id, created_by)
          values (${organizationId}, ${projectId}::uuid, 1, ${body}, ${READER}, ${READER})`)
      )

    const assignedOn = async (organizationId: string, projectId: string | null, filename: string, folderId: string | null = null) => {
      const documentId = first(
        await withTenant({ organizationId, userId: READER }, () =>
          db.execute<{ id: string }>(sql`
            insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome, folder_id)
            values (${organizationId}, ${projectId}::uuid, ${projectId ? 'project' : 'office_shelf'}, ${filename}, gen_random_uuid(),
                    ${`proj_op_${filename}_${STAMP}`}, ${OTHER}, 'completed', 'clean', ${folderId}::uuid) returning id`)
        )
      )
      const [row] = await withTenant({ organizationId, userId: READER }, () =>
        repo.insertDocumentAnnotations({
          organizationId, documentId, versionId: null, authorKind: 'person', createdBy: OTHER, marks: [mark({ body: filename, assigneeUserId: READER })],
        })
      )
      return row
    }

    beforeAll(async () => {
      places.open = await project(ORG, 'Schule')
      places.closed = await project(ORG, 'Geheim')
      places.foreign = await project(OTHER_ORG, 'Fremdbau')
      await assignedOn(ORG, places.open, 'schule.pdf')
      await assignedOn(ORG, places.closed, 'geheim.pdf')
      await assignedOn(OTHER_ORG, places.foreign, 'fremd.pdf')
      await assignedOn(ORG, ids.project, 'verschlossen.pdf', ids.folder)
      await assignedOn(ORG, null, 'buero.pdf')
      await handOver(ORG, places.open, 'aus einer Antwort')
      await handOver(ORG, places.closed, 'geheime Antwort')
      await handOver(OTHER_ORG, places.foreign, 'fremde Antwort')
      const rows = await inOrg(() => db.execute<{ id: string; name: string; collection_name: string }>(sql`
        select id, name, collection_name from projects where id in (${ids.project}::uuid, ${places.open}::uuid)`))
      mayOpen.projects = [...rows].map(({ id, name, collection_name }) => ({ id, name, collectionName: collection_name }) as unknown as Project)
      mayOpen.closedFolderIds = [ids.folder]
    })

    it('answers what is open for the person, each issue with its project, and none of a closed project, folder or another office', async () => {
      const answer = await listed({ assignee: 'me' })
      expect(answer.marks.map((one) => [one.documentName, one.projectName])).toEqual([
        ['a-Grundriss.pdf', 'Wohnbau'],
        ['buero.pdf', null],
        ['schule.pdf', 'Schule'],
      ])
      expect(answer.issues.map((one) => [one.body, one.projectName])).toEqual([['aus einer Antwort', 'Schule']])
      expect(answer.total).toBe(4)
      const everything = JSON.stringify(await listed({ status: 'all', limit: '100' }))
      for (const kept of ['geheim', 'fremd', 'verschlossen', 'closed.pdf', 'held-foreign.pdf', places.closed, places.foreign]) {
        expect(everything).not.toContain(kept)
      }
    })

    it('pages without a double or a gap across projects', async () => {
      const seen: string[] = []
      let cursor: string | null = null
      do {
        const answer = await listed({ limit: '2', ...(cursor ? { cursor } : {}) })
        seen.push(...answer.marks.map((one) => one.id))
        cursor = answer.nextCursor
      } while (cursor)
      const whole = await listed({ limit: '100' })
      expect(seen).toEqual(whole.marks.map((one) => one.id))
      expect(whole.total).toBe(whole.marks.length + whole.issues.length)
    })

    it('takes a person without any project to the office shelf alone', async () => {
      const before = mayOpen.projects
      mayOpen.projects = []
      const answer = await listed({ assignee: 'me' })
      mayOpen.projects = before
      expect(answer.marks.map((one) => one.documentName)).toEqual(['buero.pdf'])
      expect(answer).toMatchObject({ issues: [], total: 1 })
    })

    it('keeps what changed since a day on the office’s calendar, an answer in the thread of a handed-over issue included', async () => {
      await inOrg(() => db.execute(sql`update document_annotations set updated_at = '2026-01-10T22:59:00Z' where organization_id = ${ORG}`))
      await inOrg(() => db.execute(sql`update project_issues set updated_at = '2026-01-10T22:59:00Z' where organization_id = ${ORG}`))
      await inOrg(() => db.execute(sql`update document_annotations set updated_at = '2026-01-10T23:00:00Z', status = 'resolved', closed_by = ${OTHER}, closed_at = '2026-01-10T23:00:00Z' where organization_id = ${ORG} and body = 'schule.pdf'`))
      const since = { since: '2026-01-11', status: 'all' }
      expect(await listed(since)).toMatchObject({ since: '2026-01-11', marks: [{ documentName: 'schule.pdf', status: 'resolved' }], issues: [], total: 1 })

      await inOrg(() => db.execute(sql`
        insert into project_issue_replies (organization_id, issue_id, body, created_by, by_agent, created_at)
        select organization_id, id, 'Welche Tür?', ${OTHER}, false, '2026-01-12T08:00:00Z' from project_issues where project_id = ${places.open}::uuid`))
      expect(await listed(since)).toMatchObject({ issues: [{ body: 'aus einer Antwort' }], total: 2 })
      expect(await listed({ ...since, since: '2026-01-13' })).toMatchObject({ marks: [], issues: [], total: 0 })
    })

    it('counts what else waits for the person beside their issues, by the kind of work', async () => {
      const item = (type: string, groupKey: string, recipient = READER, organizationId = ORG, actionable = true) =>
        withTenant({ organizationId, userId: READER }, () =>
          db.execute(sql`
            insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable)
            values (${organizationId}, ${recipient}, ${type}, 'project', ${places.open}, ${`${groupKey}_${STAMP}`}, ${actionable})`)
        )
      await item('document.review_requested', 'r1')
      await item('drawing_review.response_requested', 'r2')
      await item('task_run.waiting', 't1')
      await item('annotation.assigned_to_you', 'a1')
      await item('agent.asks_you', 'q1')
      await item('annotation.activity', 'n1', READER, ORG, false)
      await item('task_run.waiting', 't2', OTHER)
      await item('task_run.waiting', 't3', READER, OTHER_ORG)

      expect((await listed({ assignee: 'me' })).alsoWaiting).toEqual({ reviews: 2, taskRuns: 1, otherRequests: 1 })
      expect((await listed({ assignee: OTHER })).alsoWaiting).toBeUndefined()
    })
  })

  it('reads nothing for another organization', async () => {
    const page = await withTenant({ organizationId: OTHER_ORG, userId: READER }, () => read({}, OTHER_ORG))
    expect(page.records).toEqual([])
  })
})

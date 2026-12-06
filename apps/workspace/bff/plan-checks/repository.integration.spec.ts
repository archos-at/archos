/**
 * @vitest-environment node
 *
 * Plan checks against a REAL Postgres (migration 0287), through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/plan-checks/repository.integration.spec.ts
 *
 * The unit specs mock this module; these prove what the database holds by itself: another
 * organization reads nothing; a file of another project, a revision of another document and a
 * second check for one finding are refused; the lifecycle's columns go together; a point not
 * checked carries its reason; the moves are compare-and-swap; a check goes with its project.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { memberReader } from '@/lib/documents/document-reader'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_check_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const ANNA = 'user_check_anna'
const SCOPE = { reader: memberReader(ANNA), hiddenFolderIds: [] }

describe.skipIf(!url)('plan checks against Postgres', () => {
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const ids = { project: '', otherProject: '', doc: '', otherDoc: '', version: '', otherVersion: '', annotation: '' }

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: ANNA }, run)
  const first = (rows: unknown): string => (rows as { rows?: { id: string }[] }).rows?.[0]?.id ?? (rows as { id: string }[])[0].id
  const insertProject = (name: string) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, ${name}, ${ANNA}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
  const insertDocument = (projectId: string, name: string) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
                     VALUES (${ORG}, ${ANNA}, ${name}, ${`k/${randomUUID()}`}, 'c', 'completed', 'project', ${projectId}::uuid) RETURNING id`)
    ).then(first)
  const insertVersion = (documentId: string, projectId: string) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, storage_key, created_by)
                     VALUES (${ORG}, ${documentId}::uuid, ${projectId}::uuid, 1, 'draft', ${`k/${randomUUID()}`}, ${ANNA}) RETURNING id`)
    ).then(first)

  const newCheck = (over: Partial<Parameters<typeof repo.insertPlanCheck>[0]> = {}) =>
    as(ORG, () =>
      repo.insertPlanCheck({
        organizationId: ORG,
        projectId: ids.project,
        title: 'Floor plans against the room schedule',
        purpose: null,
        focus: ['areas'],
        startedBy: ANNA,
        startedByKind: 'person',
        conversationId: null,
        documents: [{ documentId: ids.doc, versionId: ids.version, role: 'subject', pages: [1, 2], note: null }],
        points: ['Room areas', 'Room numbers'],
        ...over,
      })
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    ids.project = await insertProject('Check')
    ids.otherProject = await insertProject('Elsewhere')
    ids.doc = await insertDocument(ids.project, 'Ground floor.pdf')
    ids.otherDoc = await insertDocument(ids.otherProject, 'Schnitt.pdf')
    ids.version = await insertVersion(ids.doc, ids.project)
    ids.otherVersion = await insertVersion(ids.otherDoc, ids.otherProject)
    ids.annotation = await as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
                     VALUES (${ORG}, ${ids.doc}::uuid, 1, 1, 'point', 0.5, 0.5, 'defect', 'Area differs', 'agent', 'proposed', ${ANNA}) RETURNING id`)
    ).then(first)
  })

  afterAll(async () => {
    await withPlatformAccess('plan check spec cleanup', () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('creates a planned check with its files and points, and only its organization reads it', async () => {
    const check = await newCheck()
    expect(check.status).toBe('planned')
    const points = await as(ORG, () => repo.listCheckPoints(ORG, check.id))
    expect(points.map((point) => [point.position, point.outcome])).toEqual([[1, 'planned'], [2, 'planned']])
    const files = await as(ORG, () => repo.listCheckDocuments(ORG, check.id, SCOPE))
    expect(files).toMatchObject([{ documentId: ids.doc, versionId: ids.version, pages: [1, 2], versionNumber: 1 }])
    expect(await as(OTHER_ORG, () => repo.findPlanCheck(OTHER_ORG, ids.project, check.id))).toBeNull()
    expect(await as(OTHER_ORG, () => repo.listCheckPoints(OTHER_ORG, check.id))).toEqual([])
  })

  it('refuses a file of another project and a revision of another document', async () => {
    await expect(
      newCheck({ documents: [{ documentId: ids.otherDoc, versionId: ids.otherVersion, role: 'subject', pages: null, note: null }] })
    ).rejects.toThrow()
    await expect(
      newCheck({ documents: [{ documentId: ids.doc, versionId: ids.otherVersion, role: 'subject', pages: null, note: null }] })
    ).rejects.toThrow()
  })

  it('holds the lifecycle: start, then finish once, never back to running', async () => {
    const check = await newCheck()
    const started = await as(ORG, () => repo.moveCheck(ORG, check.id, ['planned'], { to: 'running', confirmedBy: ANNA, conversationId: null as unknown as string }))
    expect(started?.status).toBe('running')
    expect(started?.startedAt).not.toBeNull()
    expect(await as(ORG, () => repo.moveCheck(ORG, check.id, ['planned'], { to: 'running', confirmedBy: ANNA, conversationId: null as unknown as string }))).toBeNull()
    const done = await as(ORG, () => repo.moveCheck(ORG, check.id, ['running'], { to: 'done', summary: 'Two deviations.' }))
    expect(done?.finishedAt).not.toBeNull()
    expect(await as(ORG, () => repo.moveCheck(ORG, check.id, ['running'], { to: 'cancelled', summary: null }))).toBeNull()
  })

  it('refuses a started check without the person who confirmed it', async () => {
    const check = await newCheck()
    await expect(
      as(ORG, () => db.execute(sql`UPDATE plan_checks SET status = 'running', started_at = now() WHERE id = ${check.id}::uuid`))
    ).rejects.toThrow()
  })

  it('records outcomes only while running, and a point not checked must say why', async () => {
    const check = await newCheck()
    const [point] = await as(ORG, () => repo.listCheckPoints(ORG, check.id))
    expect(await as(ORG, () => repo.recordPointOutcomes(ORG, check.id, [{ pointId: point.id, outcome: 'checked', reason: null }], []))).toEqual({
      running: false,
      unknown: [],
    })
    await as(ORG, () => repo.moveCheck(ORG, check.id, ['planned'], { to: 'running', confirmedBy: ANNA, conversationId: null as unknown as string }))
    const recorded = await as(ORG, () =>
      repo.recordPointOutcomes(ORG, check.id, [{ pointId: point.id, outcome: 'undecidable', reason: 'No areas in the schedule' }], ['Door widths'])
    )
    expect(recorded).toEqual({ running: true, unknown: [] })
    expect((await as(ORG, () => repo.listCheckPoints(ORG, check.id))).map((row) => row.position)).toEqual([1, 2, 3])
    await expect(
      as(ORG, () => repo.recordPointOutcomes(ORG, check.id, [{ pointId: point.id, outcome: 'not_checked', reason: null }], []))
    ).rejects.toThrow()
    expect(await as(ORG, () => repo.closeOpenPoints(ORG, check.id, 'run_ended'))).toBe(2)
  })

  it('links a finding to one check only, and the link goes with the annotation', async () => {
    const one = await newCheck()
    const two = await newCheck()
    expect(await as(ORG, () => repo.insertFindings(ORG, one.id, [ids.annotation]))).toEqual({ linked: [ids.annotation], elsewhere: [] })
    expect(await as(ORG, () => repo.insertFindings(ORG, two.id, [ids.annotation]))).toEqual({ linked: [], elsewhere: [ids.annotation] })
    expect(await as(ORG, () => repo.listCheckFindings(ORG, one.id, SCOPE))).toMatchObject([{ annotationId: ids.annotation, kind: 'defect' }])
    expect(await as(ORG, () => repo.findProjectAnnotations(ORG, ids.otherProject, [ids.annotation], SCOPE))).toEqual([])
  })

  it('pages the list newest first with a keyset', async () => {
    const rows = await as(ORG, () => repo.listPlanChecks(ORG, ids.project, { limit: 2 }))
    expect(rows).toHaveLength(2)
    const after = await as(ORG, () =>
      repo.listPlanChecks(ORG, ids.project, {
        limit: 50,
        before: { createdAt: new Date(rows[1].check.createdAt).toISOString(), id: rows[1].check.id },
      })
    )
    expect(after.map((row) => row.check.id)).not.toContain(rows[0].check.id)
    expect(after.map((row) => row.check.id)).not.toContain(rows[1].check.id)
  })
})

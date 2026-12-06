/**
 * @vitest-environment node
 *
 * A finding set aside with its reason, against a REAL Postgres (migration 0292),
 * through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/annotations/set-aside-repository.integration.spec.ts
 *
 * What the database holds by itself: only a finding is set aside, only while it
 * is dismissed, a note only with a reason, a subject only on a finding; the
 * moves are compare-and-swap; a running plan check notes what it did not raise,
 * and another organization reads none of it.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { memberReader } from '@/lib/documents/document-reader'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_aside_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const ANNA = 'user_aside_anna'
const SCOPE = { reader: memberReader(ANNA), hiddenFolderIds: [] }

describe('the suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('setting a finding aside, against Postgres', () => {
  let repo: typeof import('./set-aside-repository')
  let checks: typeof import('@/lib/plan-checks/repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const ids = { project: '', doc: '', version: '' }
  let number = 0

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: ANNA }, run)
  const first = (rows: unknown): string => (rows as { rows?: { id: string }[] }).rows?.[0]?.id ?? (rows as { id: string }[])[0].id
  const insertMark = (finding: string | null, status = 'proposed') => {
    number += 1
    return as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, w, h, kind, body, author_kind, status, created_by, finding, finding_group_id, finding_subject)
                     VALUES (${ORG}, ${ids.doc}::uuid, ${number}, 1, 'region', 0.1, 0.2, 0.05, 0.05, 'defect', 'Room 0.12 differs', 'agent', ${status}, ${ANNA},
                             ${finding}, ${finding ? randomUUID() : null}::uuid, ${finding ? 'Room 0.12' : null}) RETURNING id`)
    ).then(first)
  }
  const setAside = (annotationId: string, from: 'proposed' | 'open' = 'proposed') =>
    as(ORG, () =>
      repo.markSetAside({ organizationId: ORG, documentId: ids.doc, annotationId, from, reason: 'intended', note: 'On purpose', by: ANNA, at: new Date() })
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./set-aside-repository')
    checks = await import('@/lib/plan-checks/repository')
    ids.project = await as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, 'Aside', ${ANNA}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
    ids.doc = await as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
                     VALUES (${ORG}, ${ANNA}, 'Ground floor.pdf', ${`k/${randomUUID()}`}, 'c', 'completed', 'project', ${ids.project}::uuid) RETURNING id`)
    ).then(first)
    ids.version = await as(ORG, () =>
      db.execute(sql`INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, storage_key, created_by)
                     VALUES (${ORG}, ${ids.doc}::uuid, ${ids.project}::uuid, 1, 'draft', ${`k/${randomUUID()}`}, ${ANNA}) RETURNING id`)
    ).then(first)
  })

  afterAll(async () => {
    await withPlatformAccess('set-aside spec cleanup', () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('closes a proposed finding with its reason, who and when in the close, and only once', async () => {
    const id = await insertMark('deviation')
    const row = await setAside(id)
    expect(row).toMatchObject({ status: 'dismissed', setAsideReason: 'intended', setAsideNote: 'On purpose', closedBy: ANNA })
    expect(row?.closedAt).toBeInstanceOf(Date)
    expect(await setAside(id)).toBeNull()
  })

  it('sets nothing aside that is no finding', async () => {
    const id = await insertMark(null)
    expect(await setAside(id)).toBeNull()
    await expect(
      as(ORG, () => db.execute(sql`UPDATE document_annotations SET status = 'dismissed', closed_by = ${ANNA}, closed_at = now(), set_aside_reason = 'intended' WHERE id = ${id}::uuid`))
    ).rejects.toThrow()
  })

  it('refuses a reason on a live finding, an unknown reason, a note without a reason and a subject without a finding', async () => {
    const id = await insertMark('deviation')
    await expect(as(ORG, () => db.execute(sql`UPDATE document_annotations SET set_aside_reason = 'intended' WHERE id = ${id}::uuid`))).rejects.toThrow()
    await expect(
      as(ORG, () => db.execute(sql`UPDATE document_annotations SET status = 'dismissed', closed_by = ${ANNA}, closed_at = now(), set_aside_reason = 'later' WHERE id = ${id}::uuid`))
    ).rejects.toThrow()
    await expect(
      as(ORG, () => db.execute(sql`UPDATE document_annotations SET status = 'dismissed', closed_by = ${ANNA}, closed_at = now(), set_aside_note = 'Why' WHERE id = ${id}::uuid`))
    ).rejects.toThrow()
    const plain = await insertMark(null)
    await expect(as(ORG, () => db.execute(sql`UPDATE document_annotations SET finding_subject = 'Room 1' WHERE id = ${plain}::uuid`))).rejects.toThrow()
  })

  it('undoes it back to a proposal, clearing the reason with the close', async () => {
    const id = await insertMark('deviation')
    await setAside(id)
    const back = await as(ORG, () => repo.unmarkSetAside({ organizationId: ORG, documentId: ids.doc, annotationId: id, to: 'proposed', at: new Date() }))
    expect(back).toMatchObject({ status: 'proposed', setAsideReason: null, setAsideNote: null, closedBy: null, closedAt: null })
    expect(await as(ORG, () => repo.unmarkSetAside({ organizationId: ORG, documentId: ids.doc, annotationId: id, to: 'proposed', at: new Date() }))).toBeNull()
  })

  it('lists the set-aside findings of a state with their subject, to its own organization only', async () => {
    const id = await insertMark('undecidable')
    await setAside(id)
    const listed = await as(ORG, () => repo.listSetAsideFindings(ORG, [ids.doc], ['undecidable']))
    expect(listed.map((row) => [row.id, row.findingSubject, row.setAsideReason])).toEqual([[id, 'Room 0.12', 'intended']])
    expect(await as(OTHER_ORG, () => repo.listSetAsideFindings(OTHER_ORG, [ids.doc], ['undecidable']))).toEqual([])
  })

  it('notes on a running plan check of the file what it did not raise, while it stays set aside', async () => {
    const id = await insertMark('met')
    await setAside(id)
    const check = await as(ORG, () =>
      checks.insertPlanCheck({
        organizationId: ORG,
        projectId: ids.project,
        title: 'Recheck',
        purpose: null,
        focus: null,
        startedBy: ANNA,
        startedByKind: 'person',
        conversationId: null,
        documents: [{ documentId: ids.doc, versionId: ids.version, role: 'subject', pages: null, note: null }],
        points: ['Room areas'],
      })
    )
    await as(ORG, () => checks.noteNotRaisedOnRunningChecks(ORG, ids.doc, [id]))
    expect(await as(ORG, () => checks.listCheckNotRaised(ORG, check.id, SCOPE))).toEqual([])
    await as(ORG, () => checks.moveCheck(ORG, check.id, ['planned'], { to: 'running', confirmedBy: ANNA, conversationId: null as unknown as string }))
    await as(ORG, () => checks.noteNotRaisedOnRunningChecks(ORG, ids.doc, [id]))
    await as(ORG, () => checks.noteNotRaisedOnRunningChecks(ORG, ids.doc, [id]))
    expect(await as(ORG, () => checks.listCheckNotRaised(ORG, check.id, SCOPE))).toMatchObject([{ annotationId: id, reason: 'intended', closedBy: ANNA }])
    expect(await as(OTHER_ORG, () => checks.listCheckNotRaised(OTHER_ORG, check.id, SCOPE))).toEqual([])
    await as(ORG, () => repo.unmarkSetAside({ organizationId: ORG, documentId: ids.doc, annotationId: id, to: 'proposed', at: new Date() }))
    expect(await as(ORG, () => checks.listCheckNotRaised(ORG, check.id, SCOPE))).toEqual([])
  })
})

/**
 * @vitest-environment node
 *
 * Review meetings and minutes against a REAL Postgres (migration 0300), through
 * the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/review-meetings/repository.integration.spec.ts
 *
 * What the database holds by itself: one running meeting per sheet, who is in
 * the room, one record per item and meeting, minutes as a snapshot, and another
 * organization reads none of it.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_meeting_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const MIRIAM = 'user_meeting_miriam'
const ANNA = 'user_meeting_anna'
const JAKOB = `guest_${randomUUID()}`

describe('the suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('review meetings and minutes, against Postgres', () => {
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const ids = { project: '', doc: '', other: '', item: '' }
  let meetingId = ''

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: MIRIAM }, run)
  const first = (rows: unknown): string => (rows as { rows?: { id: string }[] }).rows?.[0]?.id ?? (rows as { id: string }[])[0].id
  const insertDocument = (name: string) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
                     VALUES (${ORG}, ${MIRIAM}, ${name}, gen_random_uuid(), 'c', 'completed', 'project', ${ids.project}::uuid) RETURNING id`)
    ).then(first)
  const people = [
    { personId: MIRIAM, name: 'Miriam Hofer', label: null, external: false, present: true },
    { personId: ANNA, name: 'Anna Berger', label: 'Architecture', external: false, present: true },
    { personId: JAKOB, name: 'Jakob Huber', label: 'Structural', external: true, present: false },
  ]

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    ids.project = await as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, 'Meeting', ${MIRIAM}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
    ids.doc = await insertDocument('A-102.pdf')
    ids.other = await insertDocument('A-201.pdf')
    ids.item = await as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
                     VALUES (${ORG}, ${ids.doc}::uuid, 12, 1, 'point', 0.4, 0.3, 'question', 'Unit 2 bath shaft', 'person', 'open', ${MIRIAM}) RETURNING id`)
    ).then(first)
  })

  afterAll(async () => {
    await withPlatformAccess('review meetings spec cleanup', () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('refuses a meeting whose set leaves out the sheet it starts on', async () => {
    await expect(
      repo.insertMeeting({ organizationId: ORG, documentId: ids.other, documentIds: [ids.doc], startedBy: MIRIAM, people: [] })
    ).rejects.toThrow()
  })

  it('starts one meeting per sheet, with who is in the room', async () => {
    meetingId = (await repo.insertMeeting({ organizationId: ORG, documentId: ids.doc, documentIds: [ids.doc, ids.other], startedBy: MIRIAM, people })) ?? ''
    expect(meetingId).not.toBe('')
    const again = await repo.insertMeeting({ organizationId: ORG, documentId: ids.doc, documentIds: [ids.doc], startedBy: ANNA, people: [] })
    expect(again).toBeNull()
    expect(await repo.insertMeeting({ organizationId: ORG, documentId: ids.other, documentIds: [ids.other], startedBy: ANNA, people: [] })).toBeNull()
    const running = await repo.findRunningMeeting(ORG, ids.other)
    expect(running?.people.map((person) => [person.personId, person.present])).toEqual(
      expect.arrayContaining([
        [MIRIAM, true],
        [ANNA, true],
        [JAKOB, false],
      ])
    )
  })

  it('marks who is here', async () => {
    expect(await repo.updateMeeting({ organizationId: ORG, meetingId, present: [MIRIAM, JAKOB] })).toBe(true)
    const meeting = await repo.findMeeting(ORG, meetingId)
    expect(Object.fromEntries(meeting?.people.map((person) => [person.personId, person.present]) ?? [])).toEqual({
      [MIRIAM]: true,
      [ANNA]: false,
      [JAKOB]: true,
    })
  })

  it('keeps one record per item and meeting, the later replacing the earlier', async () => {
    const base = { organizationId: ORG, meetingId, documentId: ids.doc, annotationId: ids.item, closed: false, recordedBy: MIRIAM }
    await repo.upsertRecord({ ...base, decision: 'First take', assigneeId: ANNA, dueOn: '2026-12-09', at: new Date() })
    await repo.upsertRecord({ ...base, decision: '40 × 60 cm applies.', assigneeId: ANNA, dueOn: '2026-12-11', at: new Date() })
    const records = await repo.latestRecordsOf(ORG, ids.doc)
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ decision: '40 × 60 cm applies.', assigneeId: ANNA, dueOn: '2026-12-11' })
  })

  it('ends the meeting once', async () => {
    expect(await repo.updateMeeting({ organizationId: ORG, meetingId, end: { by: MIRIAM, at: new Date() } })).toBe(true)
    expect(await repo.updateMeeting({ organizationId: ORG, meetingId, end: { by: MIRIAM, at: new Date() } })).toBe(false)
    expect(await repo.findRunningMeeting(ORG, ids.doc)).toBeNull()
    expect((await repo.findLatestMeeting(ORG, ids.doc))?.id).toBe(meetingId)
  })

  it('starts one meeting when two people start one on the same set at once, from different sheets', async () => {
    let commit = () => {}
    const held = new Promise<void>((resolve) => (commit = resolve))
    let inserted = () => {}
    const waiting = new Promise<void>((resolve) => (inserted = resolve))
    const first = as(ORG, () =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`review_meetings:${ORG}`}, 0))`)
        await tx.execute(sql`INSERT INTO review_meetings (organization_id, document_id, document_ids, started_by)
                             VALUES (${ORG}, ${ids.doc}::uuid, ARRAY[${ids.doc}, ${ids.other}]::uuid[], ${MIRIAM})`)
        inserted()
        await held
      })
    )
    await waiting
    const second = repo.insertMeeting({ organizationId: ORG, documentId: ids.other, documentIds: [ids.doc, ids.other], startedBy: ANNA, people: [] })
    await new Promise((resolve) => setTimeout(resolve, 200))
    commit()
    await first
    expect(await second).toBeNull()
    await as(ORG, () => db.execute(sql`DELETE FROM review_meetings WHERE organization_id = ${ORG} AND ended_at IS NULL`))
  })

  it('keeps minutes as a snapshot, newest first, sent only with who sent them', async () => {
    const asOf = new Date()
    const saved = await repo.insertMinutes({
      organizationId: ORG,
      documentId: ids.doc,
      reviewId: null,
      meetingId,
      asOf,
      content: { copy: 'office', items: [] },
      distribution: [ANNA, JAKOB],
      createdBy: MIRIAM,
    })
    expect(saved).toMatchObject({ sentBy: null, sentAt: null, distribution: [ANNA, JAKOB] })
    expect(await repo.markMinutesSent(OTHER_ORG, saved.id, { by: MIRIAM, at: asOf })).toBeNull()
    expect(await repo.markMinutesSent(ORG, saved.id, { by: MIRIAM, at: asOf })).toMatchObject({ sentBy: MIRIAM, sentAt: asOf })
    expect((await repo.listMinutes(ORG, ids.doc)).map((row) => row.id)).toEqual([saved.id])
    expect((await repo.findMinutes(ORG, ids.doc, saved.id))?.content).toEqual({ copy: 'office', items: [] })
  })

  it('offers the open rounds of the sheet’s own project for a meeting, not those of another', async () => {
    const elsewhere = await as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, 'Elsewhere', ${MIRIAM}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
    const away = await as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
                     VALUES (${ORG}, ${MIRIAM}, 'B-101.pdf', gen_random_uuid(), 'c', 'completed', 'project', ${elsewhere}::uuid) RETURNING id`)
    ).then(first)
    const rounds = await import('@/lib/drawing-reviews/repository')
    for (const documentId of [ids.other, away]) {
      await rounds.insertReview({ organizationId: ORG, documentId, versionId: null, dueOn: null, note: null, startedBy: MIRIAM, people: [] })
    }

    expect(await repo.openReviewSheets(ORG, ids.project)).toEqual([ids.other])
    expect(await repo.openReviewSheets(ORG, elsewhere)).toEqual([away])
    expect(await repo.openReviewSheets(OTHER_ORG, ids.project)).toEqual([])
  })

  it('shows another organization nothing', async () => {
    expect(await repo.findMeeting(OTHER_ORG, meetingId)).toBeNull()
    expect(await repo.latestRecordsOf(OTHER_ORG, ids.doc)).toEqual([])
    expect(await repo.listMinutes(OTHER_ORG, ids.doc)).toEqual([])
    const leaked = await as(OTHER_ORG, () =>
      db.execute(sql`SELECT (SELECT count(*) FROM review_meetings) + (SELECT count(*) FROM review_meeting_people)
                          + (SELECT count(*) FROM review_meeting_records) + (SELECT count(*) FROM review_minutes) AS n`)
    )
    const n = (leaked as unknown as { rows?: { n: string }[] }).rows?.[0]?.n ?? (leaked as unknown as { n: string }[])[0].n
    expect(Number(n)).toBe(0)
  })
})

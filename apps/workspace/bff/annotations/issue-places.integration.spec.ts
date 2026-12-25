/**
 * @vitest-environment node
 *
 * An Anmerkung as an issue with a place on a document (migration 0374), against a real Postgres through the restricted
 * runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/annotations/issue-places.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_issue_places_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const ANNA = `user_ip_anna_${STAMP}`
const BEN = `user_ip_ben_${STAMP}`
const GUEST = `guest_ip_${STAMP}`

describe('the issue places suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('an Anmerkung and its issue against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let repo: typeof import('./repository')
  let carrying: typeof import('./carry-repository')
  let issues: typeof import('../project-issues/repository')
  let projectId = ''

  const as = <T>(userId: string, run: () => PromiseLike<T>, organizationId = ORG) => context.withTenant({ organizationId, userId }, run)
  const rows = async <T extends Record<string, unknown>>(userId: string, query: ReturnType<typeof sql>, organizationId = ORG) =>
    Array.from(await as(userId, () => db.execute<T>(query), organizationId))

  async function plan(name: string, owner: string | null = null): Promise<string> {
    const [row] = await rows<{ id: string }>(
      owner ?? ANNA,
      sql`insert into documents (organization_id, project_id, scope, owner_user_id, filename, file_id, collection_name, created_by, status, screening_outcome)
        values (${ORG}, ${owner ? null : projectId}::uuid, ${owner ? 'personal' : 'project'}, ${owner}, ${`${name}_${randomUUID()}.pdf`}, gen_random_uuid(),
                ${`c_${STAMP}`}, ${owner ?? ANNA}, 'completed', 'clean') returning id`
    )
    return row.id
  }

  async function anmerkung(documentId: string, extra: Partial<import('./repository').NewAnnotationValues> = {}, by = ANNA) {
    const [row] = await as(by, () =>
      repo.insertDocumentAnnotations({
        organizationId: ORG,
        documentId,
        versionId: null,
        authorKind: 'person',
        createdBy: by,
        marks: [{ page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null, kind: 'defect', body: 'Tür zu schmal', basis: null, assigneeUserId: null, dueOn: null, ...extra }],
      })
    )
    return row
  }

  const reply = (annotationId: string, body: string, by = ANNA) =>
    as(by, () => repo.insertAnnotationReply({ organizationId: ORG, annotationId, authorKind: 'person', body, createdBy: by }))

  const read = (documentId: string, annotationId: string, by = ANNA) =>
    as(by, () => repo.findDocumentAnnotation(ORG, documentId, annotationId))

  async function carry(source: import('@/lib/db/schema/document-annotations').DocumentAnnotationRow, documentId: string, by = ANNA) {
    const copy = await as(by, () =>
      repo.carryAnnotationToDocument({
        organizationId: ORG, source, target: { documentId, versionId: null }, values: { mentions: [], assigneeUserId: null }, closedBy: by,
      })
    )
    await as(by, () => carrying.markCarryPlace(ORG, copy!.id, 'placed'))
    return copy!
  }

  const reword = (documentId: string, annotationId: string, body: string) =>
    as(ANNA, () => repo.updateDocumentAnnotation(ORG, documentId, annotationId, 'open', { body }))

  const issueOf = async (annotationId: string) => {
    const [row] = await rows<{ id: string; home: string; body: string; status: string }>(
      ANNA,
      sql`select i.id, i.home_document_id as home, i.body, i.status from document_annotations a join project_issues i on i.id = a.issue_id where a.id = ${annotationId}::uuid`
    )
    return row
  }

  async function untilWaiting(writers: number) {
    await expect
      .poll(async () => {
        const [row] = await rows<{ n: number }>(ANNA, sql`select count(distinct pid)::int as n from pg_locks where not granted`)
        return row.n
      }, { timeout: 5_000 })
      .toBe(writers)
  }

  const issuesAtHome = async (documentId: string, by = ANNA, organizationId = ORG) =>
    (await rows<{ body: string }>(by, sql`select body from project_issues where home_document_id = ${documentId}::uuid order by body`, organizationId)).map((row) => row.body)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    db = (await import('@/lib/db')).getDb()
    context = await import('@/lib/db/tenant-context')
    repo = await import('./repository')
    carrying = await import('./carry-repository')
    issues = await import('../project-issues/repository')
    const [project] = await rows<{ id: string }>(
      ANNA,
      sql`insert into projects (organization_id, name, created_by, collection_name) values (${ORG}, 'Schulbau', ${ANNA}, ${`p_${STAMP}`}) returning id`
    )
    projectId = project.id
  })

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from documents where organization_id = ${ORG}`)
      await db.execute(sql`delete from projects where organization_id = ${ORG}`)
    })
    await (await import('@/lib/db')).closeDb()
    vi.unstubAllEnvs()
  })

  it('gives each Anmerkung an issue that says what it says, and a measurement or a found change none', async () => {
    const sheet = await plan('EG')
    const door = await anmerkung(sheet, { assigneeUserId: BEN, dueOn: '2027-01-15', title: 'Tür 12' })
    const line = await anmerkung(sheet, { shape: 'line', points: [[0.1, 0.1], [0.2, 0.2]] as never, kind: 'hint', body: 'Achsmaß' })
    await reword(sheet, door.id, 'Tür nur 78 cm')
    expect(await issueOf(door.id)).toMatchObject({ home: sheet, body: 'Tür nur 78 cm', status: 'open' })
    expect(await issueOf(line.id)).toBeUndefined()
    expect(await issuesAtHome(sheet)).toEqual(['Tür nur 78 cm'])
    await reply(line.id, 'Nachgemessen')
    expect((await read(sheet, line.id))?.replies.map((one) => one.body)).toEqual(['Nachgemessen'])
  })

  it('takes the issue along to the newer plan and leaves at the older one what it said that day', async () => {
    const [older, newer] = [await plan('Index A'), await plan('Index B')]
    const source = await anmerkung(older, { sharedWith: [GUEST] })
    await reply(source.id, 'Bitte prüfen')
    const copy = await carry(source, newer)
    await reword(newer, copy.id, 'Intern: Honorar klären')
    await reply(copy.id, 'Nur für das Büro')

    expect((await issueOf(copy.id)).id).toBe((await issueOf(source.id)).id)
    expect(await issuesAtHome(newer)).toEqual(['Intern: Honorar klären'])
    expect(await issuesAtHome(older)).toEqual([])
    const left = await read(older, source.id)
    expect(left).toMatchObject({ body: 'Tür zu schmal', status: 'resolved', sharedWith: [GUEST], number: source.number })
    expect(left?.replies.map((one) => one.body)).toEqual(['Bitte prüfen'])
    const live = await read(newer, copy.id)
    expect(live).toMatchObject({ body: 'Intern: Honorar klären', status: 'open', sharedWith: [] })
    expect(live?.replies.map((one) => one.body)).toEqual(['Nur für das Büro'])
  })

  it('makes two issues of it once the carry is taken back, each with its own words and thread', async () => {
    const [older, newer] = [await plan('Index A'), await plan('Index B')]
    const source = await anmerkung(older)
    const copy = await carry(source, newer)
    await reword(newer, copy.id, 'Falsche Tür')
    expect(await as(ANNA, () => carrying.undoAcross(copy, source.id, ANNA))).toBe(true)

    expect(await issueOf(source.id)).toMatchObject({ home: older, body: 'Tür zu schmal', status: 'open' })
    expect(await issueOf(copy.id)).toMatchObject({ home: newer, body: 'Falsche Tür', status: 'dismissed' })
    expect(await read(older, source.id)).toMatchObject({ body: 'Tür zu schmal', status: 'open' })
    const again = await carry((await read(older, source.id))!, newer)
    expect((await issueOf(again.id)).id).toBe((await issueOf(source.id)).id)
  })

  it.each(['the carry is taken back first', 'the reply is written first'])('keeps a reply on the issue of its place when both happen at once and %s', async (first) => {
    const [older, newer] = [await plan('Index A'), await plan('Index B')]
    const source = await anmerkung(older)
    const copy = await carry(source, newer)
    const undo = () => as(ANNA, () => carrying.undoAcross(copy, source.id, ANNA))
    const write = () => reply(copy.id, 'Währenddessen')
    const [one, other] = first === 'the reply is written first' ? [write, undo] : [undo, write]

    const underWay: Promise<unknown>[] = []
    await as(ANNA, () =>
      db.transaction(async (holding) => {
        await holding.execute(sql`select 1 from document_annotations where id = ${copy.id}::uuid for no key update`)
        underWay.push(one())
        await untilWaiting(1)
        underWay.push(other())
        await untilWaiting(2)
      })
    )
    await Promise.all(underWay)

    const [written] = await rows<{ issue: string }>(ANNA, sql`select issue_id as issue from project_issue_replies where annotation_id = ${copy.id}::uuid`)
    expect(written.issue).toBe((await issueOf(copy.id)).id)
    expect(written.issue).not.toBe((await issueOf(source.id)).id)
  })

  it('makes an issue of its own of an older place somebody opens again', async () => {
    const [older, newer] = [await plan('Index A'), await plan('Index B')]
    const source = await anmerkung(older)
    const copy = await carry(source, newer)
    await as(ANNA, () => repo.updateDocumentAnnotation(ORG, older, source.id, 'resolved', { transition: { status: 'open', closedBy: null, closedAt: null } }))
    await reword(older, source.id, 'Hier doch offen')
    expect(await issueOf(source.id)).toMatchObject({ home: older, body: 'Hier doch offen', status: 'open' })
    expect(await issueOf(copy.id)).toMatchObject({ home: newer, body: 'Tür zu schmal', status: 'open' })
  })

  it('goes home to the older plan when the newer one is deleted for good, and goes with the last one', async () => {
    const [first, second, third] = [await plan('Index A'), await plan('Index B'), await plan('Index C')]
    const source = await anmerkung(first)
    const onSecond = await carry(source, second)
    const onThird = await carry((await read(second, onSecond.id))!, third)
    const issue = (await issueOf(onThird.id)).id
    await reply(source.id, 'Vom ersten Plan')
    const drop = (documentId: string) => rows(ANNA, sql`delete from documents where id = ${documentId}::uuid`)

    await drop(third)
    expect(await issueOf(onSecond.id)).toMatchObject({ id: issue, home: second })
    await drop(first)
    expect(await issueOf(onSecond.id)).toMatchObject({ id: issue, home: second })
    await drop(second)
    expect(await rows(ANNA, sql`select 1 as one from project_issues where id = ${issue}::uuid`)).toEqual([])
    expect(await rows(ANNA, sql`select 1 as one from project_issue_replies where issue_id = ${issue}::uuid`)).toEqual([])
  })

  it('keeps the words and the thread of an own file to its owner, also once a shared plan was carried into it', async () => {
    const [shared, own] = [await plan('Index A'), await plan('Entwurf', ANNA)]
    const source = await anmerkung(shared)
    await reply(source.id, 'Für alle')
    const copy = await carry(source, own)
    await reword(own, copy.id, 'Mein Entwurf dazu')
    await reply(copy.id, 'Nur ich')

    const seenBy = async (person: string, organizationId = ORG) => ({
      issues: await issuesAtHome(own, person, organizationId),
      items: (await rows<{ body: string }>(person, sql`select body from annotation_items where id in (${source.id}::uuid, ${copy.id}::uuid) order by body`, organizationId)).map((row) => row.body),
      replies: (await rows<{ body: string }>(person, sql`select body from project_issue_replies where annotation_id in (${source.id}::uuid, ${copy.id}::uuid) order by body`, organizationId)).map((row) => row.body),
      thread: (await rows<{ body: string }>(person, sql`select body from annotation_item_replies where annotation_id in (${source.id}::uuid, ${copy.id}::uuid) order by body`, organizationId)).map((row) => row.body),
    })
    expect(await seenBy(ANNA)).toEqual({ issues: ['Mein Entwurf dazu'], items: ['Mein Entwurf dazu', 'Tür zu schmal'], replies: ['Für alle', 'Nur ich'], thread: ['Für alle', 'Nur ich'] })
    expect(await seenBy(BEN)).toEqual({ issues: [], items: ['Tür zu schmal'], replies: ['Für alle'], thread: ['Für alle'] })
    expect(await seenBy(ANNA, OTHER_ORG)).toEqual({ issues: [], items: [], replies: [], thread: [] })
  })

  it('lists no Anmerkung among the issues of the project, whose numbers go on untouched', async () => {
    await anmerkung(await plan('OG'))
    expect(await as(ANNA, () => issues.countProjectIssues(ORG, [projectId]))).toBe(0)
    expect(await as(ANNA, () => issues.listProjectIssues(ORG, [projectId], { statuses: ['open', 'resolved', 'dismissed'] }))).toEqual([])
  })

  it('writes no issue of its own for a colleague who may not read the plan', async () => {
    const own = await plan('Entwurf', ANNA)
    await expect(
      rows(BEN, sql`insert into project_issues (organization_id, home_document_id, kind, body, created_by) values (${ORG}, ${own}::uuid, 'hint', 'Untergeschoben', ${BEN})`)
    ).rejects.toThrow()
  })

  it('leaves the two writers of an issue to the triggers: the runtime role may not call them', async () => {
    const door = await anmerkung(await plan('EG'))
    await expect(rows(ANNA, sql`select issue_loses_its_place(${door.id}::uuid, ${ORG})`)).rejects.toThrow()
  })
})

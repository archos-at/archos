/**
 * @vitest-environment node
 *
 * Issues handed over from a private chat, against a real Postgres through the
 * restricted runtime role (migration 0353, ADR-0228). `task db:test:rls` runs it.
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_project_issues_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const OWNER = `user_pi_owner_${STAMP}`
const COLLEAGUE = `user_pi_colleague_${STAMP}`
const CHAT = `s_pi_${STAMP}`
const ANSWER = randomUUID()

describe('the project issues suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('project issues against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let repo: typeof import('./repository')
  let projectId = ''

  const as = <T>(userId: string, run: () => PromiseLike<T>, organizationId = ORG) => context.withTenant({ organizationId, userId }, run)
  const handOver = (body: string, dueOn: string | null = null, again = true) =>
    as(OWNER, () =>
      repo.insertProjectIssue({
        organizationId: ORG, projectId, body, assigneeUserId: COLLEAGUE, dueOn, createdBy: OWNER, conversationId: CHAT, answerMessageId: ANSWER,
        answer: { content: 'Der Fluchtweg ist zu lang.', answeredAt: '2026-12-20T10:00:00.000Z', metadata: {} },
      }, { again })
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    db = (await import('@/lib/db')).getDb()
    context = await import('@/lib/db/tenant-context')
    repo = await import('./repository')
    const rows = await as(OWNER, () =>
      db.execute<{ id: string }>(sql`insert into projects (organization_id, name, created_by, collection_name)
        values (${ORG}, 'Punkte', ${OWNER}, ${`proj_pi_${STAMP}`}) returning id`)
    )
    projectId = String([...rows][0].id)
    await as(OWNER, () => db.execute(sql`insert into conversations (id, organization_id, project_id, created_by, visibility) values (${CHAT}, ${ORG}, ${projectId}::uuid, ${OWNER}, 'private')`))
    await as(OWNER, () => db.execute(sql`insert into messages (id, conversation_id, organization_id, role, content) values (${ANSWER}::uuid, ${CHAT}, ${ORG}, 'assistant', 'Der Fluchtweg ist zu lang.')`))
  })

  afterAll(async () => {
    if (projectId) {
      await as(OWNER, () => db.execute(sql`delete from conversations where id = ${CHAT}`))
      await as(OWNER, () => db.execute(sql`delete from projects where id = ${projectId}::uuid`))
    }
    vi.unstubAllEnvs()
  })

  it('numbers issues handed over at the same moment without a gap or a double', async () => {
    const rows = await Promise.all([handOver('a'), handOver('b', '2026-12-30'), handOver('c')])
    expect(rows.map((row) => row.number).sort()).toEqual([1, 2, 3])
  })

  it('refuses the same text of an answer a second time unless it is meant, and takes another finding of it', async () => {
    await expect(handOver('a', null, false)).rejects.toBeInstanceOf(repo.AnswerAlreadyHandedOverError)
    const ofChat = await as(COLLEAGUE, () => repo.listIssuesOfConversation(ORG, projectId, CHAT))
    expect(ofChat.map((row) => [row.number, row.answerMessageId])).toEqual([[1, ANSWER], [2, ANSWER], [3, ANSWER]])
    expect(await as(COLLEAGUE, () => repo.listIssuesOfConversation(OTHER_ORG, projectId, CHAT), OTHER_ORG)).toEqual([])
  })

  it('sees through line breaks and spaces, and lets only one of two people send the same finding at once', async () => {
    const both = await Promise.allSettled([handOver('Tür zu schmal', null, false), handOver('  Tür\n zu   schmal ', null, false)])
    expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
    const kept = await as(OWNER, () => repo.listIssuesOfConversation(ORG, projectId, CHAT))
    const [added] = kept.slice(-1)
    await as(OWNER, () => db.execute(sql`delete from project_issues where id = ${added.id}::uuid`))
    expect(kept).toHaveLength(4)
  })

  it('keeps replies in order, for this office only, and drops them with the issue', async () => {
    const [issue] = await as(OWNER, () => repo.listOpenProjectIssues(ORG, projectId))
    const reply = (body: string, createdBy: string) =>
      as(createdBy, () => repo.insertIssueReply({ organizationId: ORG, issueId: issue.id, body, createdBy, byAgent: false }))
    await reply('Welche Tür?', COLLEAGUE)
    await reply('Die zum Hof.', OWNER)
    expect((await as(OWNER, () => repo.listIssueReplies(ORG, issue.id))).map((row) => row.body)).toEqual(['Welche Tür?', 'Die zum Hof.'])
    const stolen = await as(COLLEAGUE, () => db.execute(sql`select id from project_issue_replies where issue_id = ${issue.id}::uuid`), OTHER_ORG)
    expect([...stolen]).toEqual([])
    await expect(
      as(COLLEAGUE, () => db.execute(sql`insert into project_issue_replies (organization_id, issue_id, body, created_by) values (${ORG}, ${issue.id}::uuid, 'fremd', ${COLLEAGUE})`), OTHER_ORG)
    ).rejects.toThrow()
    const gone = await handOver('mit Antwort')
    await as(OWNER, () => repo.insertIssueReply({ organizationId: ORG, issueId: gone.id, body: 'x', createdBy: OWNER, byAgent: true }))
    await as(OWNER, () => db.execute(sql`delete from project_issues where id = ${gone.id}::uuid`))
    expect(await as(OWNER, () => repo.listIssueReplies(ORG, gone.id))).toEqual([])
  })

  it('gives a colleague the answer that was handed over while its private chat stays closed to them', async () => {
    const messages = await as(COLLEAGUE, () => db.execute(sql`select id from messages where conversation_id = ${CHAT}`))
    expect([...messages]).toEqual([])
    const listed = await as(COLLEAGUE, () => repo.listOpenProjectIssues(ORG, projectId, { assigneeUserId: COLLEAGUE }))
    expect(listed).toHaveLength(3)
    expect(await as(COLLEAGUE, () => repo.countOpenProjectIssues(ORG, projectId, { assigneeUserId: COLLEAGUE }))).toBe(3)
    expect(await as(OWNER, () => repo.countOpenProjectIssues(ORG, projectId, { assigneeUserId: OWNER }))).toBe(0)
    expect(listed[0]).toMatchObject({ body: 'b', dueOn: '2026-12-30', answer: { content: 'Der Fluchtweg ist zu lang.' } })
  })

  it('shows another office nothing, even asked by id', async () => {
    const [issue] = await as(OWNER, () => repo.listOpenProjectIssues(ORG, projectId))
    const stolen = await as(COLLEAGUE, () => db.execute(sql`select id from project_issues where id = ${issue.id}::uuid`), OTHER_ORG)
    expect([...stolen]).toEqual([])
    expect(await as(COLLEAGUE, () => repo.countOpenProjectIssues(OTHER_ORG, projectId, { assigneeUserId: COLLEAGUE }), OTHER_ORG)).toBe(0)
  })

  it('changes an issue only from the status it was read in, and drops it from the open ones', async () => {
    const [issue] = await as(OWNER, () => repo.listOpenProjectIssues(ORG, projectId))
    const closed = { status: 'resolved' as const, closedBy: COLLEAGUE, closedAt: new Date() }
    expect(await as(COLLEAGUE, () => repo.updateProjectIssue(ORG, projectId, issue.id, 'open', closed))).toMatchObject({ status: 'resolved' })
    expect(await as(COLLEAGUE, () => repo.updateProjectIssue(ORG, projectId, issue.id, 'open', closed))).toBeNull()
    expect((await as(OWNER, () => repo.listOpenProjectIssues(ORG, projectId))).map((row) => row.id)).not.toContain(issue.id)
    expect(await as(COLLEAGUE, () => repo.countOpenProjectIssues(ORG, projectId, { assigneeUserId: COLLEAGUE }))).toBe(2)
  })

  it('finds the due ones, and keeps an issue with its answer once the chat is deleted', async () => {
    const issue = await handOver('d', '2026-12-31')
    const due = await as(OWNER, () => repo.listDueIssuesPage(ORG, { from: '2026-12-31', through: '2026-12-31' }, null, 10))
    expect(due.map((row) => row.id)).toEqual([issue.id])
    await as(OWNER, () => db.execute(sql`delete from conversations where id = ${CHAT}`))
    expect(await as(COLLEAGUE, () => repo.findProjectIssue(ORG, projectId, issue.id))).toMatchObject({
      conversationId: null, answerMessageId: null, answer: { content: 'Der Fluchtweg ist zu lang.' },
    })
  })
})

/**
 * @vitest-environment node
 *
 * The chat of a run against a REAL Postgres through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/tasks/run-chat.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runChatId, runMessageId } from './task-thread'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_runchat_${STAMP}`
const ME = `user_runchat_${STAMP}`

describe.skipIf(!url)('the chat of a run against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let conversations: typeof import('@/lib/conversations/repository')
  let tasks: typeof import('./repository')
  let chat: typeof import('./run-chat')
  let project = ''
  let definition = ''

  const asMe = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: ME }, fn)
  const asScheduler = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG }, fn)

  async function ran(report: string, daysAgo: number, review: string | null = null): Promise<string> {
    const runId = crypto.randomUUID()
    const conversationId = await chat.openRunChat({
      runId,
      organizationId: ORG,
      projectId: project,
      definitionId: definition,
      requesterUserId: ME,
      title: 'Wochencheck',
      assignment: 'Was ist neu?',
    })
    await conversations.insertMessages([
      { id: runMessageId(runId), conversationId, role: 'assistant', content: report, metadata: {}, createdAt: new Date() },
    ])
    await db.execute(sql`
      insert into task_runs (id, organization_id, project_id, definition_id, kind, title, plan, requester_user_id, trigger,
                             status, review, reviewed_by, reviewed_at, skill_snapshot, conversation_id, run_message_id, created_at)
      values (${runId}::uuid, ${ORG}, ${project}::uuid, ${definition}::uuid, 'document', 'Wochencheck',
              '{"prompt":"Was ist neu?","skill":{},"dataSources":null}'::jsonb, ${ME}, 'schedule', 'succeeded', ${review},
              ${review && ME}, ${review && new Date().toISOString()}::timestamptz, '{}'::jsonb, ${conversationId}, ${runMessageId(runId)}, now() - make_interval(days => ${daysAgo}))`)
    return runId
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    conversations = await import('@/lib/conversations/repository')
    tasks = await import('./repository')
    chat = await import('./run-chat')
    project = String(
      Array.from(
        await asMe(() =>
          db.execute<{ id: string }>(sql`
            insert into projects (organization_id, name, created_by, collection_name)
            values (${ORG}, 'Seestadt', ${ME}, ${`proj_runchat_${STAMP}`}) returning id`)
        )
      )[0]?.id
    )
    definition = (
      await asMe(() =>
        tasks.insertDefinition({
          organizationId: ORG,
          projectId: project,
          kind: 'document',
          title: 'Wochencheck',
          plan: { prompt: 'Was ist neu?', skill: {} as never, dataSources: null },
          requesterUserId: ME,
          trigger: 'schedule',
          scheduleCron: '0 7 * * 1',
        } as never)
      )
    ).id
  })

  afterAll(async () => {
    if (!db) return
    await asMe(() => db.execute(sql`delete from task_runs where organization_id = ${ORG}`))
    await asMe(() => db.execute(sql`delete from messages where organization_id = ${ORG}`))
    await asMe(() => db.execute(sql`delete from conversations where organization_id = ${ORG}`))
    await asMe(() => db.execute(sql`delete from task_definitions where organization_id = ${ORG}`))
    await asMe(() => db.execute(sql`delete from projects where organization_id = ${ORG}`))
  })

  it('opens by its id, stays out of the chat list even after its task is gone, and a typed chat stays in', async () => {
    const run = await asScheduler(() => ran('Drei Pläne.', 3))
    const typed = runChatId(crypto.randomUUID())
    await asMe(() =>
      conversations.insertConversation({ id: typed, organizationId: ORG, createdBy: ME, title: 'Getippt', projectId: project })
    )
    const listed = () =>
      asMe(() => conversations.listVisibleConversations(ORG, ME, { projectId: project, place: 'project' })).then((rows) => rows.map((row) => row.id))

    expect(await listed()).toEqual([typed])
    expect((await asMe(() => conversations.findConversationInOrg(runChatId(run), ORG)))?.jobId).toBe(definition)
    await asMe(() => db.execute(sql`update conversations set job_id = null where id = ${runChatId(run)}`))
    expect(await listed()).toEqual([typed])
    expect(await asMe(() => chat.buildConversationRunBlock(runChatId(run), ORG))).toContain('Drei Pläne.')
    expect(await asMe(() => chat.buildConversationRunBlock(runChatId(run), 'org_other'))).toBeNull()
  })

  it('stays out of the chat list after retention removed its run', async () => {
    const run = await asScheduler(() => ran('Alt.', 400))
    await asMe(() => db.execute(sql`delete from task_runs where id = ${run}::uuid`))
    const rows = await asMe(() => conversations.listVisibleConversations(ORG, ME, { projectId: project, place: 'project' }))

    expect(rows.map((row) => row.id)).not.toContain(runChatId(run))
  })

  it('hands a scheduled run the newest result nobody rejected', async () => {
    await asScheduler(() => ran('Vier Pläne.', 2))
    await asScheduler(() => ran('Falsch.', 1, 'rejected'))
    await asScheduler(() => ran('  ', 0))

    expect((await asScheduler(() => tasks.findPreviousResult(definition, ORG, false)))?.report).toBe('Vier Pläne.')
  })

  it('waits for an answer once, and its result is then the answer given in its chat', async () => {
    const run = await asScheduler(() => ran('Welches Datum gilt?', 0))
    expect(await asScheduler(() => tasks.markRunWaiting(run, ORG))).toBeNull()
    await asMe(() => db.execute(sql`update task_runs set status = 'running', created_at = now() + interval '1 minute' where id = ${run}::uuid`))
    expect((await asScheduler(() => tasks.markRunWaiting(run, ORG)))?.status).toBe('waiting')
    expect((await asScheduler(() => tasks.findPreviousResult(definition, ORG, false)))?.report).toBe('Vier Pläne.')

    const resultMessageId = crypto.randomUUID()
    await asMe(() =>
      conversations.insertMessages([
        { id: resultMessageId, conversationId: runChatId(run), role: 'assistant', content: 'Fünf Pläne.', metadata: {}, createdAt: new Date() },
      ])
    )
    await asMe(() => tasks.updateRun(run, ORG, { status: 'succeeded', resultMessageId, filingStatus: 'awaiting_approval' }))
    expect((await asScheduler(() => tasks.findPreviousResult(definition, ORG, false)))?.report).toBe('Fünf Pläne.')
  })

  it('hands on nothing from a chat only its owner reads', async () => {
    await asMe(() => db.execute(sql`update conversations set visibility = 'private' where organization_id = ${ORG}`))
    await asMe(() => db.execute(sql`update task_runs set plan = jsonb_set(plan, '{brief}', '{"scope": "me"}') where organization_id = ${ORG}`))
    expect(await asScheduler(() => tasks.findPreviousResult(definition, ORG, false))).toBeNull()
    expect(await asMe(() => tasks.findPreviousResult(definition, ORG, false))).toBeNull()
    expect((await asMe(() => tasks.findPreviousResult(definition, ORG, true)))?.report).toBe('Fünf Pläne.')
    expect(await asScheduler(() => tasks.findPreviousResult(definition, ORG, true))).toBeNull()
  })

  it('opens a private chat for its owner only, never for a schedule that acts for nobody', async () => {
    const opening = () => ({
      runId: crypto.randomUUID(),
      organizationId: ORG,
      projectId: project,
      definitionId: definition,
      requesterUserId: ME,
      title: 'Nur ich',
      assignment: 'Was ist neu?',
      onlyForRequester: true,
    })
    await expect(asScheduler(() => chat.openRunChat(opening()))).rejects.toThrow()
    const opened = await asMe(() => chat.openRunChat(opening()))
    expect((await asMe(() => conversations.findConversationInOrg(opened, ORG)))?.visibility).toBe('private')
  })
})

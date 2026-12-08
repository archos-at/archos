/**
 * @vitest-environment node
 *
 * A private chat in a project against a REAL Postgres, through the restricted
 * runtime role (migration 0308, ADR-0193 amendment „A private chat is read by
 * its owner, in a project too“; KAN-87): its creator, the people it is shared
 * with and a named system reader read it and what hangs on it; a colleague of
 * the same office, an administrator and a context with no person read none of
 * it, whatever the query says. Shared with the project, it is the team's.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_private_project_chat_${STAMP}`
const OWNER = `user_ppc_owner_${STAMP}`
const GRANTEE = `user_ppc_grantee_${STAMP}`
const COLLEAGUE = `user_ppc_colleague_${STAMP}`
const ADMIN = `user_ppc_admin_${STAMP}`

const PRIVATE_CHAT = `s_ppc_private_${STAMP}`
const TEAM_CHAT = `s_ppc_team_${STAMP}`
const QUESTION = randomUUID()
const ANSWER = randomUUID()
const TEAM_MESSAGE = randomUUID()
const SESSION_DOCUMENT = randomUUID()

const CHILDREN = [
  ['messages', sql`select id::text as id from messages where conversation_id = ${PRIVATE_CHAT}`],
  ['conversation_reads', sql`select user_id as id from conversation_reads where conversation_id = ${PRIVATE_CHAT}`],
  ['answer_contexts', sql`select message_id as id from answer_contexts where conversation_id = ${PRIVATE_CHAT}`],
  ['answer_feedback', sql`select message_id as id from answer_feedback where conversation_id = ${PRIVATE_CHAT}`],
  ['session documents', sql`select id::text as id from documents where conversation_id = ${PRIVATE_CHAT}`],
] as const

describe('the private project chat suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(
      url,
      'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set, so the private project chat suite skipped ' +
        'and nothing verified that a colleague cannot read someone else’s private chat in a project. Check `task db:test:rls`.'
    ).toBeTruthy()
  })
})

describe.skipIf(!url)('a private chat in a project against live Postgres (migration 0308)', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let projectId = ''

  const as = <T>(userId: string | null, run: () => Promise<T>): Promise<T> =>
    context.withTenant({ organizationId: ORG, userId }, run)
  const ids = async (userId: string | null, query: ReturnType<typeof sql>): Promise<string[]> =>
    [...(await as(userId, () => db.execute(query)))].map((row) => String(row.id)).sort()
  const audienceVersion = async (chat: string): Promise<number> => {
    const [row] = [...(await context.withPlatformAccess('spec: audience', () =>
      db.execute(sql`select audience_version from conversations where id = ${chat}`)))]
    return Number(row?.audience_version)
  }
  const refusal = async (run: () => Promise<unknown>): Promise<string> => {
    try {
      await run()
      return 'went through'
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause
      return cause instanceof Error ? cause.message : String(error)
    }
  }
  const setVisibility = (userId: string, visibility: 'private' | 'project') =>
    as(userId, () => db.execute(sql`update conversations set visibility = ${visibility} where id = ${PRIVATE_CHAT}`))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()

    await context.withPlatformAccess('spec seed: organization', () =>
      db.execute(sql`insert into organizations (workos_organization_id, display_name) values (${ORG}, ${ORG}) on conflict do nothing`)
    )
    await as(OWNER, async () => {
      const [project] = [...(await db.execute(sql`
        insert into projects (organization_id, name, created_by, collection_name)
        values (${ORG}, 'Wohnhaus Huber', ${OWNER}, ${`proj_ppc_${STAMP}`}) returning id`))]
      projectId = String(project.id)
      await db.execute(sql`
        insert into conversations (id, organization_id, created_by, title, project_id, visibility) values
          (${PRIVATE_CHAT}, ${ORG}, ${OWNER}, 'Honorar Huber', ${projectId}, 'private'),
          (${TEAM_CHAT}, ${ORG}, ${OWNER}, 'Für das Team', ${projectId}, 'project')`)
      await db.execute(sql`
        insert into messages (id, conversation_id, organization_id, role, author_user_id, content) values
          (${QUESTION}, ${PRIVATE_CHAT}, ${ORG}, 'user', ${OWNER}, 'Wie hoch setze ich das Honorar an?'),
          (${ANSWER}, ${PRIVATE_CHAT}, ${ORG}, 'assistant', null, 'Nach HOAI Zone III.'),
          (${TEAM_MESSAGE}, ${TEAM_CHAT}, ${ORG}, 'user', ${OWNER}, 'Für das Team.')`)
      await db.execute(sql`insert into conversation_reads (conversation_id, organization_id, user_id) values (${PRIVATE_CHAT}, ${ORG}, ${OWNER})`)
      await db.execute(sql`
        insert into answer_contexts (organization_id, message_id, conversation_id, user_id, kind, solo, other_projects, workspace_read, personal_memory, personal_shelf)
        values (${ORG}, ${ANSWER}, ${PRIVATE_CHAT}, ${OWNER}, 'chat', true, 'none', 'all', true, false)`)
      await db.execute(sql`
        insert into answer_feedback (organization_id, conversation_id, message_id, user_id, verdict, comment, project_id)
        values (${ORG}, ${PRIVATE_CHAT}, ${ANSWER}, ${OWNER}, 'down', 'Falsche Zone', ${projectId})`)
      await db.execute(sql`
        insert into documents (id, organization_id, scope, conversation_id, created_by, filename, storage_key, collection_name)
        values (${SESSION_DOCUMENT}, ${ORG}, 'session', ${PRIVATE_CHAT}, ${OWNER}, 'Angebot Huber.pdf', 'k/ppc/1', ${`session_${PRIVATE_CHAT}`})`)
    })
  })

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('spec teardown', async () => {
      await db.execute(sql`delete from resource_shares where organization_id = ${ORG}`)
      await db.execute(sql`delete from answer_feedback where organization_id = ${ORG}`)
      await db.execute(sql`delete from answer_contexts where organization_id = ${ORG}`)
      await db.execute(sql`delete from documents where organization_id = ${ORG}`)
      await db.execute(sql`delete from conversations where organization_id = ${ORG}`)
      await db.execute(sql`delete from projects where organization_id = ${ORG}`)
      await db.execute(sql`delete from organizations where workos_organization_id = ${ORG}`)
    })
    vi.unstubAllEnvs()
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('shows its creator the chat and everything that hangs on it', async () => {
    expect(await ids(OWNER, sql`select id from conversations where id = ${PRIVATE_CHAT}`)).toEqual([PRIVATE_CHAT])
    for (const [table, query] of CHILDREN) {
      expect(await ids(OWNER, query), table).not.toEqual([])
    }
  })

  it.each([
    ['a colleague of the same office', COLLEAGUE],
    ['an administrator, who is a person like any other here', ADMIN],
    ['a context with neither a person nor a named system reader', null],
  ])('shows %s none of it, whatever the WHERE names, and keeps the team chat open to them', async (_who, reader) => {
    expect(await ids(reader, sql`select id from conversations where project_id = ${projectId} order by id`)).toEqual([TEAM_CHAT])
    for (const [table, query] of CHILDREN) {
      expect(await ids(reader, query), table).toEqual([])
    }
    expect(await ids(reader, sql`select id::text as id from messages where conversation_id = ${TEAM_CHAT}`)).toEqual([TEAM_MESSAGE])
  })

  it('lets nobody else write into it, rename it or take it over', async () => {
    expect(
      await refusal(() =>
        as(COLLEAGUE, () =>
          db.execute(sql`insert into messages (conversation_id, organization_id, role, content) values (${PRIVATE_CHAT}, ${ORG}, 'user', 'planted')`)
        )
      )
    ).toMatch(/row-level security/)
    await as(COLLEAGUE, () => db.execute(sql`update conversations set title = 'taken', visibility = 'project' where id = ${PRIVATE_CHAT}`))
    await as(ADMIN, () => db.execute(sql`delete from conversations where id = ${PRIVATE_CHAT}`))
    expect(await ids(OWNER, sql`select visibility as id from conversations where title = 'Honorar Huber'`)).toEqual(['private'])
    expect(
      await refusal(() =>
        as(COLLEAGUE, () =>
          db.execute(sql`
            insert into conversations (id, organization_id, created_by, project_id, visibility)
            values (${`s_ppc_planted_${STAMP}`}, ${ORG}, ${OWNER}, ${projectId}, 'private')`)
        )
      )
    ).toMatch(/row-level security/)
  })

  it('refuses a colleague who would take the team chat private and so out of everyone else’s reach', async () => {
    expect(
      await refusal(() => as(COLLEAGUE, () => db.execute(sql`update conversations set visibility = 'private' where id = ${TEAM_CHAT}`)))
    ).toMatch(/row-level security/)
    expect(await ids(COLLEAGUE, sql`select id from conversations where id = ${TEAM_CHAT}`)).toEqual([TEAM_CHAT])
  })

  it('lets the named system readers act for the chat', async () => {
    for (const reader of ['agent-host', 'conversation-memory'] as const) {
      const seen = await context.withSystemReader(ORG, reader, () =>
        db.execute(sql`select id::text as id from messages where conversation_id = ${PRIVATE_CHAT}`)
      )
      expect([...seen].map((row) => String(row.id)).sort(), reader).toEqual([QUESTION, ANSWER].sort())
    }
  })

  it('lets a member leaving or a project deleted reach every chat in it, where the administrator who did it sees only their own', async () => {
    const { listConversationIdsForProject } = await import('./repository')
    expect((await as(ADMIN, () => listConversationIdsForProject(projectId, ORG))).sort()).toEqual([TEAM_CHAT])
    const cleanup = await as(ADMIN, () =>
      context.withSystemReaderInsteadOfPerson(ORG, 'collaboration-cleanup', () => listConversationIdsForProject(projectId, ORG))
    )
    expect([...cleanup].sort()).toEqual([PRIVATE_CHAT, TEAM_CHAT].sort())
  })

  it('opens the chat to a grantee, written only by someone who may read it, and closes it when the grant goes', async () => {
    const grant = (userId: string, subject: string) =>
      as(userId, () =>
        db.execute(sql`
          insert into resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by)
          values (${ORG}, 'conversation', ${PRIVATE_CHAT}, ${subject}, 'collaborator', ${userId})`)
      )
    expect(await refusal(() => grant(COLLEAGUE, COLLEAGUE))).toMatch(/only someone who may read a personal chat grants it/)

    const before = await audienceVersion(PRIVATE_CHAT)
    await grant(OWNER, GRANTEE)
    expect(await audienceVersion(PRIVATE_CHAT)).toBe(before + 1)
    expect(await ids(GRANTEE, sql`select id::text as id from messages where conversation_id = ${PRIVATE_CHAT}`)).toEqual(
      [QUESTION, ANSWER].sort()
    )
    expect(await ids(COLLEAGUE, sql`select id from conversations where id = ${PRIVATE_CHAT}`)).toEqual([])

    await as(GRANTEE, () =>
      db.execute(sql`delete from resource_shares where resource_id = ${PRIVATE_CHAT} and subject_user_id = ${GRANTEE}`)
    )
    expect(await audienceVersion(PRIVATE_CHAT)).toBe(before + 2)
    expect(await ids(GRANTEE, sql`select id from conversations where id = ${PRIVATE_CHAT}`)).toEqual([])
  })

  it('opens the chat to the project when its owner shares it, and closes it when they take it back, each a new audience', async () => {
    const before = await audienceVersion(PRIVATE_CHAT)
    await setVisibility(OWNER, 'project')
    expect(await audienceVersion(PRIVATE_CHAT)).toBe(before + 1)
    expect(await ids(COLLEAGUE, sql`select id::text as id from messages where conversation_id = ${PRIVATE_CHAT}`)).toEqual(
      [QUESTION, ANSWER].sort()
    )

    await setVisibility(OWNER, 'private')
    expect(await audienceVersion(PRIVATE_CHAT)).toBe(before + 2)
    expect(await ids(COLLEAGUE, sql`select id from conversations where id = ${PRIVATE_CHAT}`)).toEqual([])
    for (const [table, query] of CHILDREN) {
      expect(await ids(COLLEAGUE, query), table).toEqual([])
    }
  })
})

/**
 * @vitest-environment node
 *
 * What a chat list says about its chats, against a REAL Postgres, through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/conversations/attention-repository.integration.spec.ts
 *
 * What it proves: the last thing said is found past notes that say nothing, with the open question and how far this
 * person has read; another person's read mark and another office's chat stay out; a chat is called by its first
 * question.
 */
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const STAMP = Date.now()
const ORG = `org_att_${STAMP}`
const OTHER_ORG = `org_att_other_${STAMP}`
const OWNER = `user_att_${STAMP}`
const COLLEAGUE = `user_att_colleague_${STAMP}`
const url = process.env.TEST_DATABASE_URL
const minute = (n: number) => new Date(Date.UTC(2026, 10, 24, 10, n))

describe('the attention suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('how listed chats stand, against Postgres', () => {
  let attention: typeof import('./attention-repository')
  let repository: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let getDb: typeof import('@/lib/db').getDb
  let resourceShares: typeof import('@/lib/db/schema/resource-shares').resourceShares

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    attention = await import('./attention-repository')
    repository = await import('./repository')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    getDb = (await import('@/lib/db')).getDb
    resourceShares = (await import('@/lib/db/schema/resource-shares')).resourceShares
  })

  const as = <T>(userId: string, fn: () => PromiseLike<T>, organizationId = ORG) => withTenant({ organizationId, userId }, fn)

  const chatWith = async (
    said: readonly { role: string; content?: string; metadata?: Record<string, unknown> }[],
    organizationId = ORG
  ): Promise<{ id: string; messageIds: string[] }> => {
    const id = `s_att_${randomUUID()}`
    await as(OWNER, () => repository.insertConversation({ id, organizationId, createdBy: OWNER, title: null, projectId: null, startedInPersonal: true }), organizationId)
    const rows = said.map((message, index) => ({
      id: randomUUID(),
      conversationId: id,
      organizationId,
      content: message.content ?? `m${index}`,
      role: message.role,
      metadata: message.metadata,
      createdAt: minute(index),
    }))
    if (rows.length > 0) await as(OWNER, () => repository.insertMessages(rows), organizationId)
    return { id, messageIds: rows.map((row) => row.id) }
  }

  const prompt = (more: Record<string, unknown> = {}) => ({ messageType: 'prompt', prompt: { promptId: 'p1', ...more } })

  it('finds the last thing said past a note, with an open question and whom it asks', async () => {
    const answered = await chatWith([
      { role: 'user', metadata: { messageType: 'user' } },
      { role: 'assistant', metadata: { messageType: 'agent_response' } },
      { role: 'assistant', metadata: { messageType: 'status' } },
    ])
    const asking = await chatWith([{ role: 'user' }, { role: 'assistant', metadata: prompt({ promptFor: OWNER }) }])
    const settled = await chatWith([
      { role: 'user' },
      { role: 'assistant', metadata: { ...prompt(), promptState: { response: 'ja', respondedAt: '2026-11-24T10:05:00Z' } } },
    ])
    const empty = await chatWith([])

    const last = await as(OWNER, () => attention.listLastSaid(ORG, OWNER, [answered.id, asking.id, settled.id, empty.id]))
    expect(last.get(answered.id)).toEqual({
      messageId: answered.messageIds[1],
      saidAt: minute(1),
      role: 'assistant',
      messageType: 'agent_response',
      openPrompt: false,
      promptFor: null,
      read: null,
    })
    expect(last.get(asking.id)).toMatchObject({ openPrompt: true, promptFor: OWNER })
    expect(last.get(settled.id)).toMatchObject({ openPrompt: false })
    expect(last.has(empty.id)).toBe(false)
  })

  it('reads this person’s mark and nobody else’s', async () => {
    const chat = await chatWith([{ role: 'user' }, { role: 'assistant' }])
    await as(OWNER, () =>
      getDb().insert(resourceShares).values({
        organizationId: ORG,
        resourceType: 'conversation',
        resourceId: chat.id,
        subjectUserId: COLLEAGUE,
        role: 'viewer',
        grantedBy: OWNER,
      })
    )
    await as(COLLEAGUE, () => repository.upsertConversationRead({ conversationId: chat.id, userId: COLLEAGUE, lastReadMessageId: chat.messageIds[1] }))
    expect((await as(OWNER, () => attention.listLastSaid(ORG, OWNER, [chat.id]))).get(chat.id)?.read).toBeNull()

    await as(OWNER, () => repository.upsertConversationRead({ conversationId: chat.id, userId: OWNER, lastReadAt: minute(9), lastReadMessageId: chat.messageIds[0] }))
    expect((await as(OWNER, () => attention.listLastSaid(ORG, OWNER, [chat.id]))).get(chat.id)?.read).toEqual({ at: minute(9), messageId: chat.messageIds[0] })
  })

  it('answers nothing about another office’s chat', async () => {
    const theirs = await chatWith([{ role: 'user', content: 'Geheim' }], OTHER_ORG)
    expect(await as(OWNER, () => attention.listLastSaid(ORG, OWNER, [theirs.id]))).toEqual(new Map())
    expect(await as(OWNER, () => attention.listFirstQuestions(ORG, [theirs.id]))).toEqual(new Map())
  })

  it('knows a chat by its first question', async () => {
    const chat = await chatWith([
      { role: 'user', content: `Wie lang darf ein Fluchtweg sein? ${'x'.repeat(300)}` },
      { role: 'assistant', metadata: prompt() },
      { role: 'user', content: 'Wien' },
    ])
    const words = (await as(OWNER, () => attention.listFirstQuestions(ORG, [chat.id]))).get(chat.id)
    expect(words).toMatch(/^Wie lang darf ein Fluchtweg sein\?/)
    expect(words).toHaveLength(200)
  })
})

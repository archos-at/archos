/**
 * @vitest-environment node
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_erase_${STAMP}`
const USER = `user_erase_${STAMP}`
const CHAT = `s_erase_chat_${STAMP}`
const HELD_CHAT = `s_erase_held_${STAMP}`
const LIVE_CHAT = `s_erase_live_${STAMP}`

type QueueRow = {
  entity_id: string
  status: string
  requested_by: string
  display_name: string
  purge_after: Date
  attempts: number
}

class Rollback extends Error {}

describe.skipIf(!url)('chat erasure retry queue against live Postgres (migration 0095)', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')

  const inOrg = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: USER }, fn)

  async function queueRows(entityId: string): Promise<QueueRow[]> {
    const rows = await withPlatformAccess('test: read queue', () =>
      db.execute<QueueRow>(sql`
        select entity_id, status, requested_by, display_name, purge_after, attempts
          from deletion_queue
         where entity_type = 'conversation' and entity_id = ${entityId}
         order by requested_at`),
    )
    return Array.from(rows).map((row) => ({ ...row, purge_after: new Date(row.purge_after) }))
  }

  async function makeDue(entityId: string): Promise<void> {
    await withPlatformAccess('test: make due', () =>
      db.execute(sql`
        update deletion_queue set purge_after = now() - interval '1 minute'
         where entity_type = 'conversation' and entity_id = ${entityId} and status = 'pending'`),
    )
  }

  async function claimableIds(): Promise<string[]> {
    const { claimNext } = await import('../../purger/db.js')
    const client = postgres(url as string, { prepare: false, max: 1 })
    const claimed: string[] = []
    try {
      await client.begin(async (tx) => {
        await tx.unsafe('SET LOCAL ROLE app_platform')
        for (let i = 0; i < 1000; i += 1) {
          const entry = await claimNext(tx as never)
          if (!entry) break
          claimed.push(entry.entity_id)
        }
        throw new Rollback()
      })
    } catch (error) {
      if (!(error instanceof Rollback)) throw error
    } finally {
      await client.end()
    }
    return claimed
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    repo = await import('./repository')
    db = (await import('@/lib/db')).getDb()

    await withPlatformAccess('test seed: organization', () =>
      db.execute(
        sql`insert into organizations (workos_organization_id, display_name) values (${ORG}, ${ORG}) on conflict do nothing`,
      ),
    )
    await inOrg(() =>
      db.execute(sql`
        insert into conversations (id, organization_id, created_by, title) values
          (${CHAT}, ${ORG}, ${USER}, 'Brandschutz'),
          (${HELD_CHAT}, ${ORG}, ${USER}, null),
          (${LIVE_CHAT}, ${ORG}, ${USER}, 'Lebendig')
      `),
    )
  })

  beforeEach(async () => {
    await withPlatformAccess('test: clear holds', () =>
      db.execute(sql`delete from legal_holds where organization_id = ${ORG}`),
    )
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from legal_holds where organization_id = ${ORG}`)
      await db.execute(sql`delete from deletion_queue where organization_id = ${ORG}`)
      await db.execute(sql`delete from conversations where organization_id = ${ORG}`)
      await db.execute(sql`delete from organizations where workos_organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('marking a chat deleting queues its erasure in the same write, once', async () => {
    const before = Date.now()
    const marked = await inOrg(() => repo.markConversationDeleting(CHAT, ORG, USER))
    expect(marked?.deletedAt).toBeInstanceOf(Date)

    await inOrg(() => repo.markConversationDeleting(CHAT, ORG, USER))

    const rows = await queueRows(CHAT)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'pending', requested_by: USER, display_name: 'Brandschutz', attempts: 0 })
    expect(rows[0].purge_after.getTime()).toBeGreaterThanOrEqual(
      before + repo.CONVERSATION_ERASURE_RETRY_DELAY_MS - 5_000,
    )
    expect(await claimableIds()).not.toContain(CHAT)
  })

  it('marks a chat that was to go only while empty, not once something was said in it', async () => {
    const chat = `s_erase_said_${STAMP}`
    await inOrg(() =>
      db.execute(sql`insert into conversations (id, organization_id, created_by) values (${chat}, ${ORG}, ${USER})`),
    )
    const say = (id: string, type: string) =>
      inOrg(() =>
        db.execute(sql`
          insert into messages (id, conversation_id, role, content, metadata)
          values (${id}, ${chat}, 'user', 'x', jsonb_build_object('messageType', ${type}::text))`),
      )
    const onlyIfEmpty = () => inOrg(() => repo.markConversationDeleting(chat, ORG, USER, { onlyIfEmpty: true }))

    await say(randomUUID(), 'user')
    expect(await onlyIfEmpty()).toBeNull()
    expect(await queueRows(chat)).toEqual([])

    await inOrg(() => db.execute(sql`update messages set metadata = jsonb_build_object('messageType', 'status') where conversation_id = ${chat}`))
    expect(await onlyIfEmpty()).toMatchObject({ id: chat })
  })

  it('takes no finished answer into a chat marked deleted or erased, and waits only for one never created', async () => {
    const { withSystemReader } = await import('@/lib/db/tenant-context')
    const { persistInternalConversationMessages } = await import('./service')
    const chat = `s_erase_answer_${STAMP}`
    const save = (conversationId: string, organizationId = ORG) =>
      withSystemReader(organizationId, 'agent-host', () =>
        persistInternalConversationMessages(organizationId, conversationId, [
          { id: randomUUID(), role: 'assistant', content: 'Nachtrag.' },
        ]),
      )
    await expect(save(chat)).rejects.toMatchObject({ code: 'CONVERSATION_NOT_CREATED' })

    await inOrg(() => db.execute(sql`insert into conversations (id, organization_id, created_by) values (${chat}, ${ORG}, ${USER})`))
    expect(await save(chat)).toHaveLength(1)
    await expect(save(chat, `${ORG}_other`)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await inOrg(() => repo.markConversationDeleting(chat, ORG, USER))
    await expect(save(chat)).rejects.toMatchObject({ code: 'CONVERSATION_DELETED' })

    await inOrg(() => repo.deleteConversationInOrg(chat, ORG))
    await inOrg(() => repo.recordConversationErased(chat, ORG))
    await expect(save(chat)).rejects.toMatchObject({ code: 'CONVERSATION_DELETED' })
  })

  it('marks nothing and queues nothing for a chat of another organization', async () => {
    const marked = await withTenant({ organizationId: `${ORG}_other`, userId: USER }, () =>
      repo.markConversationDeleting(LIVE_CHAT, `${ORG}_other`, USER),
    )
    expect(marked).toBeNull()
    expect(await queueRows(LIVE_CHAT)).toHaveLength(0)
  })

  it('the purger claims a due chat erasure, and a legal hold keeps it waiting', async () => {
    await inOrg(() => repo.markConversationDeleting(HELD_CHAT, ORG, USER))
    await makeDue(HELD_CHAT)
    await makeDue(CHAT)

    expect(await claimableIds()).toEqual(expect.arrayContaining([CHAT, HELD_CHAT]))

    await inOrg(() =>
      db.execute(sql`
        insert into legal_holds (entity_type, entity_id, organization_id, reason, created_by)
        values ('conversation', ${HELD_CHAT}, ${ORG}, 'integration test', ${USER})`),
    )
    const claimable = await claimableIds()
    expect(claimable).toContain(CHAT)
    expect(claimable).not.toContain(HELD_CHAT)
    expect((await queueRows(HELD_CHAT))[0].status).toBe('pending')
  })

  it('closing the erasure takes pending and failed rows, never the purger’s claimed one', async () => {
    await withPlatformAccess('test: a failed and a claimed row', () =>
      db.execute(sql`
        update deletion_queue set status = 'failed', attempts = 10
         where entity_type = 'conversation' and entity_id = ${HELD_CHAT}`),
    )
    await inOrg(() => repo.markConversationDeleting(HELD_CHAT, ORG, USER))
    expect((await queueRows(HELD_CHAT)).map((row) => row.status)).toEqual(['failed', 'pending'])

    expect(await inOrg(() => repo.recordConversationErased(HELD_CHAT, ORG))).toBe(2)
    expect((await queueRows(HELD_CHAT)).map((row) => row.status)).toEqual(['purged', 'purged'])

    await withPlatformAccess('test: purger claimed', () =>
      db.execute(sql`
        update deletion_queue set status = 'purging', claimed_at = now()
         where entity_type = 'conversation' and entity_id = ${CHAT}`),
    )
    expect(await inOrg(() => repo.recordConversationErased(CHAT, ORG))).toBe(0)
    expect((await queueRows(CHAT))[0].status).toBe('purging')
  })

  it('a closed erasure stays closed when the purger answers late', async () => {
    const [claim] = Array.from(
      await withPlatformAccess('test: a closed row', () =>
        db.execute<{ id: string; claim_token: string }>(sql`
          update deletion_queue set status = 'purged', purged_at = now(), attempts = 10
           where entity_type = 'conversation' and entity_id = ${CHAT}
          returning id, claimed_at::text as claim_token`),
      ),
    )
    const { markFailed, markFailedPermanent, releaseHeld } = await import('../../purger/db.js')
    const client = postgres(url as string, { prepare: false, max: 1 })
    try {
      await markFailed(client as never, claim, 'chat erasure answered 502')
      await markFailedPermanent(client as never, claim, 'late')
      await releaseHeld(client as never, claim)
    } finally {
      await client.end()
    }
    expect((await queueRows(CHAT))[0]).toMatchObject({ status: 'purged', attempts: 10 })
  })
})

/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/upload-screening/service', () => ({
  maskChatText: vi.fn(async (_organizationId: string, text: string) => ({ text })),
}))

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_personal_${STAMP}`
const OTHER_ORG = `org_personal_other_${STAMP}`
const PERSON_A = `user_a_${STAMP}`
const PERSON_B = `user_b_${STAMP}`
const OUTSIDER = `user_outsider_${STAMP}`
const PERSON_C = `user_c_${STAMP}`

const A = { organizationId: ORG, userId: PERSON_A }
const B = { organizationId: ORG, userId: PERSON_B }
const ELSEWHERE = { organizationId: OTHER_ORG, userId: OUTSIDER }
const A_ELSEWHERE = { organizationId: OTHER_ORG, userId: PERSON_A }

function rootCause(error: unknown): Error {
  let current = error
  while (current instanceof Error && current.cause) current = current.cause
  return current as Error
}

describe('the personal memory suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(
      url,
      'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set, so the personal memory suite skipped ' +
        'and nothing verified that a colleague cannot read a personal note. Check `task db:test:rls`.'
    ).toBeTruthy()
  })
})

describe.skipIf(!url)('personal memory against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let service: typeof import('./service')
  let repository: typeof import('./repository')
  let temporary: typeof import('@/lib/conversations/temporary')

  type Owner = { organizationId: string; userId: string }
  const as = <T>(owner: Owner, run: () => Promise<T>): Promise<T> => withTenant(owner, run)

  const visibleTo = async (owner: Owner): Promise<string[]> => {
    const rows = await as(owner, () => db.execute(sql`select content from personal_memory order by content`))
    return [...rows].map((row) => String(row.content))
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    service = await import('./service')
    repository = await import('./repository')
    temporary = await import('@/lib/conversations/temporary')
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from personal_memory where organization_id in (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`delete from conversations where organization_id in (${ORG}, ${OTHER_ORG})`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('shows a note to the person who holds it and to nobody else, with no WHERE on the user', async () => {
    const { item, created } = await as(A, () =>
      service.createPersonalMemoryItem(A, {
        kind: 'preference',
        content: 'Wants answers in short paragraphs.',
        provenanceType: 'agent',
        sourceConversationId: 's_integration',
      })
    )
    expect(created).toBe(true)
    expect(item).toMatchObject({ organizationId: ORG, userId: PERSON_A, provenanceType: 'agent', pinned: false })

    expect((await as(A, () => service.listPersonalMemory(A))).items.map((row) => row.id)).toEqual([item.id])
    expect(await visibleTo(A)).toEqual(['Wants answers in short paragraphs.'])

    expect(await visibleTo(B)).toEqual([])
    const byId = await as(B, () => db.execute(sql`select id from personal_memory where id = ${item.id}`))
    expect([...byId]).toEqual([])
    const counted = await as(B, () => db.execute(sql`select count(*)::int as n from personal_memory`))
    expect([...counted][0].n).toBe(0)

    expect(await visibleTo(ELSEWHERE)).toEqual([])
    expect(await visibleTo(A_ELSEWHERE)).toEqual([])
  })

  it('lets nobody else update or delete the note, even with a statement that names no user', async () => {
    for (const other of [B, ELSEWHERE, A_ELSEWHERE]) {
      const updated = await as(other, () =>
        db.execute(sql`update personal_memory set content = 'rewritten by somebody else' returning id`)
      )
      expect([...updated], `update as ${other.userId} in ${other.organizationId}`).toEqual([])
      const deleted = await as(other, () => db.execute(sql`delete from personal_memory returning id`))
      expect([...deleted], `delete as ${other.userId} in ${other.organizationId}`).toEqual([])
    }

    const [note] = (await as(A, () => service.listPersonalMemory(A))).items
    expect(await as(B, () => service.listPersonalMemory(A))).toEqual({ items: [], nextCursor: null })
    expect(await as(B, () => service.editPersonalMemoryItem(A, note.id, { pinned: true }))).toBeNull()
    expect(await as(B, () => service.removePersonalMemoryItem(A, note.id))).toBe(false)
    expect(await as(B, () => repository.deleteAllPersonalMemory(A))).toBe(0)
    expect(await as(B, () => service.buildPersonalMemoryDigest(A))).toBeNull()

    expect(await visibleTo(A)).toEqual(['Wants answers in short paragraphs.'])
  })

  it('answers a conversation’s notes, each with its answer, to their owner and to nobody else (migration 0231)', async () => {
    const answer = '4f9c1d2e-3b4a-5c5d-8e6f-7a8b9c0d1e2f'
    const shared = { sourceConversationId: 's_shared_0227' }
    const { item } = await as(A, () =>
      service.createPersonalMemoryItem(A, {
        kind: 'profile',
        content: 'Leads the fire safety reviews.',
        provenanceType: 'distillation',
        sourceConversationId: shared.sourceConversationId,
        sourceMessageId: answer,
      })
    )
    expect(item.sourceMessageId).toBe(answer)

    const mine = await as(A, () => service.listPersonalMemory(A, { limit: 200, offset: 0 }, shared))
    expect(mine.items.map((row) => [row.id, row.sourceMessageId])).toEqual([[item.id, answer]])
    expect((await as(A, () => service.listPersonalMemory(A))).items.length).toBeGreaterThan(1)

    for (const other of [B, ELSEWHERE, A_ELSEWHERE]) {
      const theirs = await as(other, () => service.listPersonalMemory(other, { limit: 200, offset: 0 }, shared))
      expect(theirs.items, `list as ${other.userId} in ${other.organizationId}`).toEqual([])
      expect((await as(other, () => service.listPersonalMemory(A, { limit: 200, offset: 0 }, shared))).items).toEqual([])
      const byAnswer = await as(other, () =>
        db.execute(sql`select id from personal_memory where source_message_id = ${answer}::uuid`)
      )
      expect([...byAnswer], `select by answer as ${other.userId}`).toEqual([])
    }

    expect(await as(A, () => service.removePersonalMemoryItem(A, item.id))).toBe(true)
  })

  it('refuses a row written for somebody else, or into another organization', async () => {
    const insertFor = (connection: Owner, organizationId: string, userId: string) =>
      as(connection, () =>
        db.execute(
          sql`insert into personal_memory (organization_id, user_id, kind, content)
              values (${organizationId}, ${userId}, 'profile', 'planted')`
        )
      ).then(
        () => null,
        (error: unknown) => rootCause(error)
      )

    expect((await insertFor(B, ORG, PERSON_A))?.message).toMatch(/row-level security/i)
    expect((await insertFor(B, OTHER_ORG, PERSON_B))?.message).toMatch(/row-level security/i)
    expect(await visibleTo(A)).toEqual(['Wants answers in short paragraphs.'])
  })

  describe('a correction', () => {
    const asC = { organizationId: ORG, userId: `user_corrects_${STAMP}` }
    const keep = (content: string, provenanceType: 'agent' | 'user' = 'agent', pinned = false) =>
      as(asC, () => service.createPersonalMemoryItem(asC, { kind: 'preference', content, provenanceType, pinned }))
    const correct = (supersedesContent: string, content: string, provenanceType: 'agent' | 'user' = 'agent') =>
      as(asC, () => service.createPersonalMemoryItem(asC, { kind: 'preference', content, provenanceType, supersedesContent }))
    const clear = () => as(asC, () => service.clearPersonalMemory(asC))

    it('keeps one of two notes that correct each other at the same time', async () => {
      for (let round = 0; round < 8; round += 1) {
        await clear()
        await keep('Prefers tables.')
        await keep('Prefers lists.')
        await Promise.allSettled([correct('Prefers tables.', 'Prefers lists.'), correct('Prefers lists.', 'Prefers tables.')])
        expect(await visibleTo(asC)).toHaveLength(1)
      }
    })

    it('leaves the note that remains as protected as the one it replaces', async () => {
      await clear()
      await keep('Prefers tables.', 'user', true)
      await keep('Prefers lists.')
      const { item } = await correct('Prefers tables.', 'Prefers lists.', 'user')
      expect(item).toMatchObject({ content: 'Prefers lists.', pinned: true, provenanceType: 'user' })
      expect(await visibleTo(asC)).toEqual(['Prefers lists.'])
      await expect(correct('Prefers lists.', 'Prefers prose.')).rejects.toMatchObject({ status: 409 })
      await clear()
    })
  })

  it('protects from the agent what the person worded, or said again and pinned, over the agent’s note', async () => {
    const D = { organizationId: ORG, userId: `user_d_${STAMP}` }
    const keep = (content: string, provenanceType: 'user' | 'agent', pinned?: boolean) =>
      as(D, () => service.createPersonalMemoryItem(D, { kind: 'preference', content, provenanceType, pinned }))

    await keep('Prefers tables.', 'agent')
    const restated = await keep('prefers TABLES', 'user', true)
    expect(restated).toMatchObject({ created: false, item: { provenanceType: 'user', pinned: true } })
    expect((await keep('Prefers tables.', 'agent')).item).toMatchObject({ provenanceType: 'user', pinned: true })
    expect(await as(D, () => service.forgetPersonalMemoryItem(D, 'Prefers tables.'))).toEqual({ removedId: null, refused: 'curated' })
    await as(D, () => service.clearPersonalMemory(D))
  })

  it('keeps one row per person and normalized text, and lets a colleague hold the same sentence', async () => {
    const again = await as(A, () =>
      service.createPersonalMemoryItem(A, {
        kind: 'preference',
        content: '  WANTS answers in short paragraphs!! ',
        provenanceType: 'distillation',
      })
    )
    expect(again.created).toBe(false)
    expect(await visibleTo(A)).toEqual(['Wants answers in short paragraphs.'])

    const raced = await as(A, () =>
      repository.insertPersonalMemory({
        ...A,
        kind: 'preference',
        content: 'wants ANSWERS in short paragraphs',
        contentKey: 'wants answers in short paragraphs',
      })
    ).then(
      () => null,
      (error: unknown) => error
    )
    const { isUniqueViolation } = await import('@/lib/db/errors')
    expect(isUniqueViolation(raced)).toBe(true)

    const forB = await as(B, () =>
      service.createPersonalMemoryItem(B, {
        kind: 'preference',
        content: 'Wants answers in short paragraphs.',
        provenanceType: 'user',
      })
    )
    expect(forB.created).toBe(true)
    expect(await visibleTo(A)).toHaveLength(1)
    expect(await visibleTo(B)).toHaveLength(1)

    const second = await as(A, () =>
      service.createPersonalMemoryItem(A, { kind: 'profile', content: 'Leads the fire-safety reviews.', provenanceType: 'agent' })
    )
    await expect(
      as(A, () => service.editPersonalMemoryItem(A, second.item.id, { content: 'wants answers, in short paragraphs' }))
    ).rejects.toMatchObject({ status: 409 })
  })

  it('builds the turn’s block from the person’s own notes only, pinned first', async () => {
    const [profile] = (await as(A, () => service.listPersonalMemory(A))).items.filter((row) => row.kind === 'profile')
    await as(A, () => service.editPersonalMemoryItem(A, profile.id, { pinned: true }))

    const digest = await as(A, () => service.buildPersonalMemoryDigest(A))

    expect(digest).toBe(
      [
        'PERSONAL_MEMORY v1',
        '- [pinned | profile] "Leads the fire-safety reviews."',
        '- [preference] "Wants answers in short paragraphs."',
      ].join('\n')
    )
  })

  it('pages the list in its order, pinned first, with a cursor to the rest', async () => {
    const first = await as(A, () => service.listPersonalMemory(A, { limit: 1, offset: 0 }))
    expect(first.items.map((row) => row.kind)).toEqual(['profile'])
    expect(first.nextCursor).toBe('1')

    const rest = await as(A, () => service.listPersonalMemory(A, { limit: 1, offset: 1 }))
    expect(rest.items.map((row) => row.kind)).toEqual(['preference'])
    expect(rest.nextCursor).toBeNull()
  })

  it('erases every note of one person and leaves the colleague’s', async () => {
    expect(await as(A, () => repository.deleteAllPersonalMemory(A))).toBe(2)
    expect(await visibleTo(A)).toEqual([])
    expect(await visibleTo(B)).toEqual(['Wants answers in short paragraphs.'])
  })

  it('refuses a memory write from a temporary conversation, and from no other (migration 0230)', async () => {
    const TEMPORARY = `s_temporary_${STAMP}`
    const KEPT = `s_kept_${STAMP}`
    await as(A, () =>
      db.execute(
        sql`insert into conversations (id, organization_id, created_by, temporary)
            values (${TEMPORARY}, ${ORG}, ${PERSON_A}, true), (${KEPT}, ${ORG}, ${PERSON_A}, default)`
      )
    )

    await expect(as(A, () => temporary.requireConversationKeepsMemory(TEMPORARY, ORG))).rejects.toMatchObject({
      status: 403,
      code: 'TEMPORARY_CONVERSATION',
    })
    await expect(as(A, () => temporary.requireConversationKeepsMemory(KEPT, ORG))).resolves.toBeUndefined()
    await expect(as(A, () => temporary.requireConversationKeepsMemory(`s_missing_${STAMP}`, ORG))).resolves.toBeUndefined()
    expect(await as(ELSEWHERE, () => temporary.isTemporaryConversation(TEMPORARY, OTHER_ORG))).toBe(false)
  })

  it('keeps notes with no ASCII letter as notes of their own (migration 0232)', async () => {
    const C = { organizationId: ORG, userId: PERSON_C }
    const keep = (content: string) =>
      as(C, () => service.createPersonalMemoryItem(C, { kind: 'preference', content, provenanceType: 'user' }))

    const written = [await keep('Привет'), await keep('Здравствуйте, отвечайте кратко'), await keep('ÄÖÜ')]

    expect(written.map((result) => result.created)).toEqual([true, true, true])
    expect(new Set(written.map((result) => result.item.id)).size).toBe(3)
    expect((await visibleTo(C)).sort()).toEqual(['Здравствуйте, отвечайте кратко', 'Привет', 'ÄÖÜ'].sort())
    expect((await keep('  привет! ')).created).toBe(false)
    const blank = await as(C, () =>
      repository.insertPersonalMemory({ ...C, kind: 'profile', content: '!!!', contentKey: ' ' })
    ).then(
      () => null,
      (error: unknown) => rootCause(error).message
    )
    expect(blank).toContain('personal_memory_content_key_present')
  })
})

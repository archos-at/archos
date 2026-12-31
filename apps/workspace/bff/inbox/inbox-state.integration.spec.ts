/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/inbox/inbox-state.integration.spec.ts
 */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isStale } from './inbox-stale'
import { INBOX_PLACES, placeOf, type InboxPlace } from './inbox-state'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_inbox_state_${Date.now()}`
const ME = 'user_inbox_state'
const OTHER = 'user_inbox_state_other'
const HOUR = 3_600_000

const FILTER_OF: Record<InboxPlace, 'requests' | 'news' | 'later' | 'done'> = { todo: 'requests', news: 'news', later: 'later', done: 'done' }
const BOOLS = [false, true]
const SNOOZES = [null, -HOUR, HOUR]

const COMBINATIONS = BOOLS.flatMap((actionable) =>
  SNOOZES.flatMap((snooze) =>
    BOOLS.flatMap((archived) => BOOLS.flatMap((resolved) => BOOLS.map((inert) => ({ actionable, snooze, archived, resolved, inert }))))
  )
).map((facts, index) => ({ ...facts, key: `${ORG}/${index}` }))

describe.skipIf(!url)('the four places against Postgres', () => {
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const as = <T>(userId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId }, run)
  const list = (filter: 'requests' | 'news' | 'later' | 'done', cursor: import('./repository').InboxCursor | null = null, limit = 100) =>
    as(ME, () => repo.listInboxItems(ORG, ME, { filter, limit, cursor, types: repo.EVERY_INBOX_TYPE }))
  const idOf = async (key: string): Promise<string> => {
    const [row] = await as(ME, () => db.execute<{ id: string }>(sql`select id from inbox_items where group_key = ${key}`)).then((result) => [...((result as { rows?: { id: string }[] }).rows ?? (result as never))] as { id: string }[])
    return row!.id
  }
  const at = (offset: number | null) => (offset === null ? null : new Date(Date.now() + offset).toISOString())
  const insert = (key: string, facts: Partial<(typeof COMBINATIONS)[number]>) =>
    as(ME, () =>
      db.execute(sql`
        insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, snoozed_until, archived_at, resolved_at, inert_at)
        values (${ORG}, ${ME}, ${facts.actionable ? 'mention.requested' : 'conversation.activity'}, 'conversation', 'c', ${key}, ${facts.actionable ?? false},
                ${at(facts.snooze ?? null)}::timestamptz, ${facts.archived ? at(-HOUR) : null}::timestamptz, ${facts.resolved ? at(-HOUR) : null}::timestamptz, ${facts.inert ? at(-HOUR) : null}::timestamptz)`)
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    for (const { key, ...facts } of COMBINATIONS) await insert(key, facts)
  })

  afterAll(async () => {
    await withPlatformAccess('inbox state spec cleanup', () => db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG}`))
  })

  it('lists every combination of facts in the one place the state machine names, and nowhere else', async () => {
    const found = new Map<string, InboxPlace[]>()
    for (const place of INBOX_PLACES) {
      for (const row of await list(FILTER_OF[place])) found.set(row.groupKey, [...(found.get(row.groupKey) ?? []), place])
    }
    for (const { key, actionable, snooze, archived, resolved, inert } of COMBINATIONS) {
      const place = placeOf({ actionable, over: archived || resolved || inert, snoozedUntil: at(snooze) })
      expect(found.get(key), JSON.stringify({ actionable, snooze, archived, resolved, inert })).toEqual([place])
    }
  })

  it('counts the places as long as they are', async () => {
    const counts = await as(ME, () => repo.countInboxFilters(ORG, ME, repo.EVERY_INBOX_TYPE))
    expect(counts).toMatchObject({ requests: (await list('requests')).length, news: (await list('news')).length, later: (await list('later')).length })
  })

  it.each(['later', 'done'] as const)('pages through „%s“ without losing or repeating a row', async (filter) => {
    for (const n of [1, 2]) await insert(`${ORG}/${filter}-${n}`, filter === 'later' ? { snooze: HOUR } : { archived: true })
    const whole = (await list(filter)).map((row) => row.id)
    expect(whole.length).toBeGreaterThan(2)
    const seen: string[] = []
    let cursor: import('./repository').InboxCursor | null = null
    for (let guard = 0; guard < 60; guard++) {
      const page = await list(filter, cursor, 2)
      seen.push(...page.map((row) => row.id))
      const last = page.at(-1)
      if (page.length < 2 || !last?.listedAtMicros) break
      cursor = { micros: last.listedAtMicros, id: last.id, due: last.listedDue }
    }
    expect(seen).toEqual(whole)
  })

  it('postpones for the recipient alone, returns the item as new at its moment, and only once', async () => {
    const key = `${ORG}/snooze`
    await insert(key, { actionable: true })
    const id = await idOf(key)
    const until = new Date(Date.now() + HOUR)
    expect(await as(OTHER, () => repo.snoozeInboxItem(ORG, OTHER, id, until, repo.EVERY_INBOX_TYPE))).toBe(false)
    expect(await as(ME, () => repo.snoozeInboxItem(ORG, ME, id, until, repo.EVERY_INBOX_TYPE))).toBe(true)
    expect((await list('later')).find((row) => row.id === id)?.snoozedUntil?.getTime()).toBe(until.getTime())

    expect(await as(ME, () => repo.returnSnoozedItem(ORG, ME, id, new Date(until.getTime() + 1000)))).toBeNull()
    expect(await as(ME, () => repo.returnSnoozedItem(ORG, ME, id, until))).toMatchObject({ id, snoozedUntil: null, readAt: null })
    expect(await as(ME, () => repo.returnSnoozedItem(ORG, ME, id, until))).toBeNull()
    expect((await list('requests')).map((row) => row.id)).toContain(id)
  })

  it('wakes a postponed or finished item when something new happens on it', async () => {
    for (const facts of [{ snooze: HOUR }, { archived: true }, { resolved: true }]) {
      const key = `${ORG}/wake-${Object.keys(facts)[0]}`
      await insert(key, { actionable: true, ...facts })
      await as(ME, () =>
        repo.upsertInboxItems([
          { organizationId: ORG, recipientUserId: ME, type: 'mention.requested', resourceType: 'conversation', resourceId: 'c', groupKey: key, actionable: true, payload: {}, count: 1 },
        ])
      )
      expect((await list('requests')).map((row) => row.groupKey), key).toContain(key)
    }
  })

  it('finishing the news leaves requests, what is postponed and what came later, and its undo restores exactly those', async () => {
    const before = { requests: (await list('requests')).length, later: (await list('later')).length }
    const news = await list('news')
    const when = new Date()
    expect(await as(ME, () => repo.archiveAllInboxItems(ORG, ME, repo.EVERY_INBOX_TYPE, when, { newsUpTo: new Date(0) }))).toBe(0)
    expect(await as(ME, () => repo.archiveAllInboxItems(ORG, ME, repo.EVERY_INBOX_TYPE, when, { newsUpTo: news[0]!.updatedAt }))).toBe(news.length)
    expect(await list('news')).toEqual([])
    expect({ requests: (await list('requests')).length, later: (await list('later')).length }).toEqual(before)
    expect(await as(ME, () => repo.unarchiveInboxItemsArchivedAt(ORG, ME, repo.EVERY_INBOX_TYPE, when))).toBe(news.length)
    expect((await list('news')).map((row) => row.id)).toEqual(news.map((row) => row.id))
  })

  it('shows an asker what others still owe them, and reminds only those who named no day, once a day', async () => {
    const { findOpenAskedBy, listOpenAskedBy, remindOfAsked } = await import('./inbox-asked')
    const key = `${ORG}/asked`
    const ask = (recipientUserId: string, facts: { snooze?: number; resolved?: boolean } = {}) =>
      as(recipientUserId, () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, asked_by, asked_at, snoozed_until, resolved_at)
          values (${ORG}, ${recipientUserId}, 'mention.requested', 'conversation', 'c', ${key}, true, ${OTHER}, now(), ${at(facts.snooze ?? null)}::timestamptz, ${facts.resolved ? at(-HOUR) : null}::timestamptz)`)
      )
    await ask('asked_open')
    await ask('asked_promised', { snooze: HOUR })
    await ask('asked_done', { resolved: true })
    const owed = (asker: string) => as(asker, () => listOpenAskedBy(ORG, asker, repo.EVERY_INBOX_TYPE))

    const rows = await owed(OTHER)
    expect(rows.map((row) => row.recipientUserId).sort()).toEqual(['asked_open', 'asked_promised'])
    expect(await owed(ME)).toEqual([])
    expect(await as(ME, () => findOpenAskedBy(ORG, ME, rows[0]!.id, repo.EVERY_INBOX_TYPE))).toBeNull()

    const remind = (asker: string) => as(asker, () => remindOfAsked(ORG, asker, key, '2026-12-22'))
    expect(await remind(ME)).toEqual([])
    expect((await remind(OTHER)).map((row) => row.recipientUserId)).toEqual(['asked_open'])
    expect(await remind(OTHER)).toEqual([])
  })

  it('an asker stops waiting once the reader put a mention on a page away, though not a request', async () => {
    const { listOpenAskedBy } = await import('./inbox-asked')
    const asker = `${OTHER}_page`
    const ask = (type: string, archived: boolean) =>
      as('named', () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, asked_by, asked_at, archived_at)
          values (${ORG}, 'named', ${type}, 'document', 'd', ${`${ORG}/${type}/${archived}`}, true, ${asker}, now(), ${archived ? at(-HOUR) : null}::timestamptz)`)
      )
    for (const type of ['document.mentioned', 'annotation.mentioned']) for (const archived of [false, true]) await ask(type, archived)
    const waiting = await as(asker, () => listOpenAskedBy(ORG, asker, repo.EVERY_INBOX_TYPE))
    expect(waiting.map((row) => `${row.type} ${row.archivedAt !== null}`).sort()).toEqual(['annotation.mentioned false', 'annotation.mentioned true', 'document.mentioned false'])
  })

  it('the bell counts who waits: two questions of one person are one', async () => {
    const reader = `${ME}_bell`
    for (const [index, asker] of ['anna', 'anna', 'jakob', null, null].entries()) {
      await as(reader, () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, asked_by)
          values (${ORG}, ${reader}, 'mention.requested', 'conversation', 'c', ${`${ORG}/bell-${index}`}, true, ${asker})`)
      )
    }
    expect(await as(reader, () => repo.countInboxBadge(ORG, reader, repo.EVERY_INBOX_TYPE))).toMatchObject({ pending: 3 })
  })

  it('the bell leaves out what lies there too long, as the page does', async () => {
    const asks = [
      { type: 'agent.proposal_waiting', days: 20, dueOn: null },
      { type: 'agent.proposal_waiting', days: 3, dueOn: null },
      { type: 'agent.proposal_waiting', days: 20, dueOn: '2027-02-01' },
      { type: 'mention.requested', days: 20, dueOn: null },
    ] as const
    for (const [index, { type, days, dueOn }] of asks.entries()) {
      const reader = `${ME}_stale_${index}`
      const updatedAt = at(-days * 24 * HOUR)!
      await as(reader, () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, payload, updated_at)
          values (${ORG}, ${reader}, ${type}, 'conversation', 'c', ${`${ORG}/stale-${index}`}, true, ${JSON.stringify(dueOn ? { dueOn } : {})}::jsonb, ${updatedAt}::timestamptz)`)
      )
      const { pending } = await as(reader, () => repo.countInboxBadge(ORG, reader, repo.EVERY_INBOX_TYPE))
      expect([index, pending]).toEqual([index, isStale({ type, dueOn, updatedAt }) ? 0 : 1])
    }
  })
})

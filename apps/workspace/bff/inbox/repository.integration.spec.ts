/**
 * @vitest-environment node
 *
 * The inbox list's paging against a REAL Postgres, through the restricted
 * runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/inbox/repository.integration.spec.ts
 *
 * What it proves, a claim about SQL a mocked handle cannot disagree with:
 * reading page after page with the cursor each page hands back returns every
 * row exactly once, newest first, also when rows share a microsecond (the id
 * breaks the tie) or only a millisecond (the cursor carries the stored
 * microsecond, which a JS `Date` would have rounded away).
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_inbox_paging_${Date.now()}`
const ME = 'user_inbox_paging'

describe.skipIf(!url)('inbox paging against Postgres', () => {
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const asMe = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: ME }, run)

  const OFFSETS = [0, 0, 0, 1, 2, 999, 1000, 1000, 1500, 2000, 3001, 3001, 5000, 9000, 9001, 12000, 12000, 20000]

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    await asMe(async () => {
      for (const [index, offset] of OFFSETS.entries()) {
        await db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id,
                                   group_key, actionable, updated_at)
          values (${ORG}, ${ME}, 'conversation.activity', 'conversation', ${`c-${index}`},
                  ${`conversation.activity:conversation:${ORG}-${index}`}, false,
                  timestamptz '2026-10-01 10:00:00+00' + ${offset}::bigint * interval '1 microsecond')`)
      }
    })
  })

  afterAll(async () => {
    await withPlatformAccess('inbox paging spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG}`)
    )
  })

  it('reads every row exactly once, newest first, page after page', async () => {
    const all = await asMe(() => repo.listInboxItems(ORG, ME, { limit: 100, types: repo.EVERY_INBOX_TYPE }))
    expect(all).toHaveLength(OFFSETS.length)
    expect(all.every((row) => typeof row.listedAtMicros === 'string')).toBe(true)

    for (const size of [1, 2, 3, 5]) {
      const seen: string[] = []
      let cursor: import('./repository').InboxCursor | null = null
      for (let guard = 0; guard < 100; guard++) {
        const page = await asMe(() => repo.listInboxItems(ORG, ME, { cursor, limit: size, types: repo.EVERY_INBOX_TYPE }))
        seen.push(...page.map((row) => row.id))
        const last = page.at(-1)
        if (page.length < size || !last?.listedAtMicros) break
        cursor = { micros: last.listedAtMicros, id: last.id }
      }
      expect(seen, `page size ${size}`).toEqual(all.map((row) => row.id))
    }
  })

  it('finds who still holds an open notice among the people asked for, whoever else was told before them', async () => {
    const groupKey = `base_knowledge.new_edition:organization:${ORG}:b1600`
    const told = ['user_anna', ...Array.from({ length: 50 }, (_, index) => `user_former_${index}`), 'user_ben']
    await asMe(async () => {
      for (const [index, recipient] of told.entries()) {
        await db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, created_at)
          values (${ORG}, ${recipient}, 'base_knowledge.new_edition', 'organization', ${ORG}, ${groupKey}, true,
                  timestamptz '2026-10-01 10:00:00+00' + ${index}::bigint * interval '1 second')`)
      }
    })
    expect(await asMe(() => repo.openRecipientsOfGroup(ORG, groupKey, ['user_ben', 'user_new']))).toEqual(['user_ben'])
    expect(await asMe(() => repo.openRecipientsOfGroup(ORG, groupKey))).toEqual(told)
  })

  it('orders by the stored microsecond, then by id', async () => {
    const all = await asMe(() => repo.listInboxItems(ORG, ME, { limit: 100, types: repo.EVERY_INBOX_TYPE }))
    const keys = all.map((row) => [BigInt(row.listedAtMicros ?? '0'), row.id] as const)
    const sorted = [...keys].sort(([ta, ia], [tb, ib]) => (ta !== tb ? (tb > ta ? 1 : -1) : ia < ib ? 1 : ia > ib ? -1 : 0))
    expect(keys).toEqual(sorted)
  })
})

describe.skipIf(!url)('a deleted reply’s rows against Postgres', () => {
  const ANCHOR = '00000000-0000-4000-8000-0000000000aa'
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const REPLY_ORG = `${ORG}_reply`

  const asMe = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: REPLY_ORG, userId: ME }, run)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    await asMe(async () => {
      for (const [index, payload] of [{ replyId: 'r1', excerpt: 'Eins' }, { replyId: 'r2' }, { replyId: null }, {}].entries()) {
        await db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id,
                                   anchor_id, group_key, actionable, payload)
          values (${REPLY_ORG}, ${ME}, 'annotation.activity', 'document', 'doc-1', ${ANCHOR},
                  ${`annotation.activity:document:doc-1:${index}`}, false, ${JSON.stringify(payload)}::jsonb)`)
      }
    })
  })

  afterAll(async () => {
    await withPlatformAccess('inbox reply spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${REPLY_ORG}`)
    )
  })

  it('turns inert only the rows that name the reply, and wipes their quote', async () => {
    const told = await asMe(() =>
      repo.markItemsInertAnchoredOn({
        organizationId: REPLY_ORG,
        types: ['annotation.activity'],
        anchorId: ANCHOR,
        payloadHas: { replyId: 'r1' },
      })
    )
    expect(told).toEqual([ME])
    const rows = await asMe(() =>
      db.execute<{ group_key: string; inert: boolean; payload: Record<string, unknown> }>(sql`
        select group_key, inert_at is not null as inert, payload from inbox_items
        where organization_id = ${REPLY_ORG} order by group_key`)
    )
    expect(Array.from(rows).map((row) => [row.group_key.slice(-1), row.inert, row.payload])).toEqual([
      ['0', true, {}],
      ['1', false, { replyId: 'r2' }],
      ['2', false, { replyId: null }],
      ['3', false, {}],
    ])
  })
})

describe.skipIf(!url)('retracting and rewording rows in place against Postgres', () => {
  const ANCHOR = '00000000-0000-4000-8000-0000000000bb'
  const OTHER = '00000000-0000-4000-8000-0000000000cc'
  const RETRACT_ORG = `${ORG}_retract`
  const STAMP = '2026-10-01 10:00:00+00'
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const asMe = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: RETRACT_ORG, userId: ME }, run)

  const insert = (tail: string, type: string, count: number, read: boolean, payload: Record<string, unknown>, anchor = ANCHOR) =>
    db.execute(sql`
      insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id,
                               anchor_id, group_key, actionable, count, payload, updated_at, read_at)
      values (${RETRACT_ORG}, ${ME}, ${type}, 'document', 'doc-1', ${anchor},
              ${`${type}:document:doc-1:${tail}`}, ${type === 'annotation.mentioned'}, ${count},
              ${JSON.stringify(payload)}::jsonb, ${STAMP}::timestamptz,
              ${read ? sql`${STAMP}::timestamptz` : sql`null`})`)

  const rows = () =>
    asMe(() =>
      db.execute<{ tail: string; count: number; inert: boolean; payload: Record<string, unknown>; moved: boolean; read: boolean }>(sql`
        select split_part(group_key, ':doc-1:', 2) as tail, count, inert_at is not null as inert, payload,
               updated_at <> ${STAMP}::timestamptz as moved, read_at is not null as read
        from inbox_items where organization_id = ${RETRACT_ORG} order by group_key`)
    ).then((result) => Array.from(result))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
  })

  beforeEach(async () => {
    await withPlatformAccess('inbox retract spec reset', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${RETRACT_ORG}`)
    )
  })

  afterAll(async () => {
    await withPlatformAccess('inbox retract spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${RETRACT_ORG}`)
    )
  })

  it('takes a deleted reply out: one less, no quote; a row that counted only it goes inert where asked, and a request stays', async () => {
    const quote = { replyId: 'r2', excerpt: 'Zwei', mentions: [], related: '4' }
    await asMe(async () => {
      await insert('a-thread', 'annotation.activity', 2, false, quote)
      await insert('b-alone', 'annotation.activity', 1, false, quote)
      await insert('c-other', 'annotation.activity', 3, false, { replyId: 'r1', excerpt: 'Eins' })
      await insert('d-ask', 'annotation.mentioned', 1, false, quote)
    })

    const clear = ['excerpt', 'mentions', 'replyId']
    await asMe(async () => {
      for (const [type, inertWhenSpent] of [['annotation.activity', true], ['annotation.mentioned', false]] as const) {
        await repo.retractOccurrenceAnchoredOn({
          organizationId: RETRACT_ORG,
          types: [type],
          anchorId: ANCHOR,
          payloadHas: { replyId: 'r2' },
          clear,
          inertWhenSpent,
        })
      }
    })

    expect((await rows()).map((row) => [row.tail, row.count, row.inert, row.payload, row.moved, row.read])).toEqual([
      ['a-thread', 1, false, { related: '4' }, false, false],
      ['b-alone', 0, true, {}, false, false],
      ['c-other', 3, false, { replyId: 'r1', excerpt: 'Eins' }, false, false],
      ['d-ask', 0, false, { related: '4' }, false, false],
    ])
  })

  it('rewords the rows quoting a reply in place, and no other row', async () => {
    await asMe(async () => {
      await insert('a-thread', 'annotation.activity', 2, true, { replyId: 'r2', excerpt: 'Alt', mentions: [{ targetId: 'u' }] })
      await insert('b-other', 'annotation.activity', 1, false, { replyId: 'r1', excerpt: 'Eins' })
    })

    await asMe(() =>
      repo.rewriteItemPayloadsAnchoredOn({
        organizationId: RETRACT_ORG,
        types: ['annotation.activity'],
        anchorId: ANCHOR,
        payloadHas: { replyId: 'r2' },
        facts: { excerpt: 'Neu', mentions: [] },
      })
    )

    expect((await rows()).map((row) => [row.tail, row.count, row.payload, row.moved, row.read])).toEqual([
      ['a-thread', 2, { replyId: 'r2', excerpt: 'Neu', mentions: [] }, false, true],
      ['b-other', 1, { replyId: 'r1', excerpt: 'Eins' }, false, false],
    ])
  })

  it('tells a „set“ row from the mark’s own rows, and an inert row counts nothing', async () => {
    await asMe(async () => {
      await insert(`set:created:miriam`, 'annotation.activity', 15, false, { related: '15', excerpt: 'Neu', variant: 'created' })
      await insert(`set:created:ben`, 'annotation.activity', 1, false, { related: '15', excerpt: 'Neu', variant: 'created' })
      await insert(ANCHOR, 'annotation.activity', 4, false, { excerpt: 'Antwort' })
      await insert(OTHER, 'annotation.activity', 2, false, { excerpt: 'Andere' }, OTHER)
    })

    await asMe(async () => {
      await repo.markItemsInertAnchoredOn({
        organizationId: RETRACT_ORG,
        types: ['annotation.activity'],
        anchorId: ANCHOR,
        groupAnchor: { isNot: 'set:' },
      })
      await repo.retractOccurrenceAnchoredOn({
        organizationId: RETRACT_ORG,
        types: ['annotation.activity'],
        anchorId: ANCHOR,
        groupAnchor: { is: 'set:' },
        clear: ['excerpt', 'mentions', 'related'],
        inertWhenSpent: true,
      })
    })

    expect((await rows()).map((row) => [row.tail, row.count, row.inert, row.payload])).toEqual([
      [ANCHOR, 0, true, {}],
      [OTHER, 2, false, { excerpt: 'Andere' }],
      ['set:created:ben', 0, true, {}],
      ['set:created:miriam', 14, false, { variant: 'created' }],
    ])
  })
})

describe.skipIf(!url)('unread anchors of a document against Postgres', () => {
  const ORG_ANCHORS = `org_inbox_anchors_${Date.now()}`
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const asMe = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG_ANCHORS, userId: ME }, run)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    const rows: Array<{
      recipient: string
      resource: string
      anchor: string | null
      actionable: boolean
      extra: string
      groupKey?: string
    }> = [
      { recipient: ME, resource: 'doc-1', anchor: 'mark-news', actionable: false, extra: '' },
      { recipient: ME, resource: 'doc-1', anchor: 'mark-news', actionable: false, extra: '' },
      { recipient: ME, resource: 'doc-1', anchor: 'mark-read', actionable: false, extra: 'read' },
      { recipient: ME, resource: 'doc-1', anchor: 'mark-request', actionable: true, extra: '' },
      { recipient: ME, resource: 'doc-1', anchor: 'mark-archived', actionable: false, extra: 'archived' },
      { recipient: ME, resource: 'doc-1', anchor: 'mark-redacted', actionable: false, extra: 'inert' },
      { recipient: ME, resource: 'doc-1', anchor: null, actionable: false, extra: '' },
      { recipient: ME, resource: 'doc-2', anchor: 'mark-elsewhere', actionable: false, extra: '' },
      { recipient: 'user_someone_else', resource: 'doc-1', anchor: 'mark-theirs', actionable: false, extra: '' },
      {
        recipient: ME,
        resource: 'doc-1',
        anchor: 'mark-newest',
        actionable: false,
        extra: '',
        groupKey: 'annotation.activity:document:doc-1:set:created:user_anna',
      },
    ]
    await asMe(async () => {
      for (const [index, row] of rows.entries()) {
        await db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, anchor_id,
                                   group_key, actionable, read_at, archived_at, inert_at)
          values (${ORG_ANCHORS}, ${row.recipient}, 'annotation.activity', 'document', ${row.resource}, ${row.anchor},
                  ${row.groupKey ?? `annotation.activity:document:${ORG_ANCHORS}-${index}`}, ${row.actionable},
                  ${row.extra === 'read' ? sql`now()` : sql`null`}, ${row.extra === 'archived' ? sql`now()` : sql`null`},
                  ${row.extra === 'inert' ? sql`now()` : sql`null`})`)
      }
    })
  })

  afterAll(async () => {
    await withPlatformAccess('inbox anchors spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG_ANCHORS}`)
    )
  })

  it('names each mark with unread news once, and none once its news is read', async () => {
    const unread = () =>
      asMe(() => repo.listUnreadAnchors(ORG_ANCHORS, ME, 'document', 'doc-1', repo.EVERY_INBOX_TYPE))
    expect(await unread()).toEqual(['mark-news'])
    expect(await asMe(() => repo.listUnreadAnchors(ORG_ANCHORS, ME, 'document', 'doc-1', []))).toEqual([])

    expect(await asMe(() => repo.markAnchorItemsRead(ORG_ANCHORS, ME, 'document', 'doc-1', 'mark-news', repo.EVERY_INBOX_TYPE))).toBe(2)
    expect(await unread()).toEqual([])
  })

  it('puts no dot on the mark a „15 Anmerkungen gesetzt“ row anchors on, and reads that row with the document’s review', async () => {
    expect(await asMe(() => repo.listUnreadAnchors(ORG_ANCHORS, ME, 'document', 'doc-1', repo.EVERY_INBOX_TYPE))).not.toContain(
      'mark-newest'
    )
    expect(
      await asMe(() => repo.markAnchorItemsRead(ORG_ANCHORS, ME, 'document', 'doc-1', 'mark-newest', repo.EVERY_INBOX_TYPE))
    ).toBe(0)
    const set = { groupAnchor: 'set:', types: repo.EVERY_INBOX_TYPE }
    expect(
      await asMe(() => repo.markResourceItemsRead(ORG_ANCHORS, ME, 'document', 'doc-1', { ...set, types: [] }))
    ).toBe(0)
    expect(await asMe(() => repo.markResourceItemsRead(ORG_ANCHORS, ME, 'document', 'doc-1', set))).toBe(1)
    expect(await asMe(() => repo.markResourceItemsRead(ORG_ANCHORS, ME, 'document', 'doc-1', set))).toBe(0)
  })
})

describe.skipIf(!url)('opening a document after a new Fassung against Postgres', () => {
  const ORG_REVISIONS = `org_inbox_revisions_${Date.now()}`
  const SOMEONE = 'user_inbox_revisions_other'
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const as = <T>(userId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG_REVISIONS, userId }, run)
  const insert = (userId: string, type: string, anchor: string | null) =>
    as(userId, () =>
      db.execute(sql`
        insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, anchor_id, group_key, actionable)
        values (${ORG_REVISIONS}, ${userId}, ${type}, 'document', 'doc-1', ${anchor}, ${`${type}:document:${ORG_REVISIONS}-${userId}`}, false)`)
    )
  const unread = (userId: string) =>
    as(userId, async () =>
      Array.from(
        await db.execute<{ type: string }>(sql`
          select type from inbox_items
          where organization_id = ${ORG_REVISIONS} and recipient_user_id = ${userId} and read_at is null order by type`)
      ).map((row) => row.type)
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
  })

  afterAll(async () => {
    await withPlatformAccess('inbox revisions spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG_REVISIONS}`)
    )
  })

  it('reads the reader’s new-Fassung row by its type alone, and leaves their Anmerkung row and another person’s row unread', async () => {
    await insert(ME, 'document.new_revision', null)
    await insert(ME, 'annotation.activity', 'mark-1')
    await insert(SOMEONE, 'document.new_revision', null)

    const read = await as(ME, () =>
      repo.markResourceItemsRead(ORG_REVISIONS, ME, 'document', 'doc-1', { types: ['document.new_revision'] })
    )

    expect(read).toBe(1)
    expect(await unread(ME)).toEqual(['annotation.activity'])
    expect(await unread(SOMEONE)).toEqual(['document.new_revision'])
  })
})

describe.skipIf(!url)('emptying the inbox against Postgres', () => {
  const EMPTY_ORG = `${ORG}_empty`
  const OTHER = 'user_inbox_empty_other'
  const BEFORE = new Date('2026-09-01T08:00:00Z')
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const as = <T>(userId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId: EMPTY_ORG, userId }, run)
  const insert = (userId: string, tail: string, type: string, actionable: boolean, readAt: Date | null, archivedAt: Date | null) =>
    as(userId, () =>
      db.execute(sql`
        insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id,
                                 group_key, actionable, read_at, archived_at)
        values (${EMPTY_ORG}, ${userId}, ${type}, 'conversation', ${`c-${tail}`}, ${`${type}:${EMPTY_ORG}-${tail}`}, ${actionable},
                ${readAt?.toISOString() ?? null}::timestamptz, ${archivedAt?.toISOString() ?? null}::timestamptz)`)
    )
  const list = (filter: 'all' | 'archived') =>
    as(ME, () => repo.listInboxItems(EMPTY_ORG, ME, { filter, limit: 100, types: repo.EVERY_INBOX_TYPE }))
  const keys = (rows: { groupKey: string }[]) => rows.map((row) => row.groupKey.split('-').at(-1)).sort()

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    await insert(ME, 'seen', 'mention.requested', true, BEFORE, null)
    await insert(ME, 'fresh', 'mention.requested', true, null, null)
    await insert(ME, 'news', 'conversation.activity', false, null, null)
    await insert(ME, 'old', 'conversation.activity', false, BEFORE, BEFORE)
    await insert(OTHER, 'theirs', 'mention.requested', true, null, null)
  })

  afterAll(async () => {
    await withPlatformAccess('inbox empty spec cleanup', () =>
      db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${EMPTY_ORG}`)
    )
  })

  it('puts away every open row, a read open request too, and its undo brings back exactly those', async () => {
    const at = new Date()
    expect(await as(ME, () => repo.archiveAllInboxItems(EMPTY_ORG, ME, repo.EVERY_INBOX_TYPE, at))).toBe(3)
    expect(await list('all')).toEqual([])
    expect(await as(ME, () => repo.countInboxBadge(EMPTY_ORG, ME, repo.EVERY_INBOX_TYPE))).toEqual({ pending: 0, unread: 0 })
    expect(await as(OTHER, () => repo.countInboxBadge(EMPTY_ORG, OTHER, repo.EVERY_INBOX_TYPE))).toEqual({ pending: 1, unread: 0 })

    const archived = new Map((await list('archived')).map((row) => [row.groupKey.split('-').at(-1), row]))
    expect(archived.get('seen')?.readAt?.toISOString()).toBe(BEFORE.toISOString())
    expect(archived.get('fresh')?.readAt?.toISOString()).toBe(at.toISOString())

    expect(await as(ME, () => repo.unarchiveInboxItemsArchivedAt(EMPTY_ORG, ME, repo.EVERY_INBOX_TYPE, at))).toBe(3)
    expect(keys(await list('all'))).toEqual(['fresh', 'news', 'seen'])
    expect(keys(await list('archived'))).toEqual(['old'])
  })
})

describe.skipIf(!url)('what waits, and the rest, against Postgres', () => {
  const COUNT_ORG = `${ORG}_counts`
  const OTHER = 'user_inbox_other'
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const as = <T>(userId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId: COUNT_ORG, userId }, run)

  const DONE = '2026-12-01T08:00:00Z'
  const ROWS: { key: string; asks: boolean; dueOn?: string; minute: number; read?: boolean; resolved?: boolean; inert?: boolean; archived?: boolean; to?: string }[] = [
    { key: 'undated-old', asks: true, minute: 1 },
    { key: 'undated-new', asks: true, minute: 9, read: true },
    { key: 'due-later', asks: true, minute: 8, dueOn: '2027-01-15' },
    { key: 'due-first', asks: true, minute: 2, dueOn: '2026-12-10', read: true },
    { key: 'due-next', asks: true, minute: 3, dueOn: '2026-12-21' },
    { key: 'due-next-newer', asks: true, minute: 4, dueOn: '2026-12-21' },
    { key: 'due-nonsense', asks: true, minute: 0, dueOn: 'bald' },
    { key: 'settled', asks: true, minute: 5, dueOn: '2026-12-01', resolved: true },
    { key: 'gone', asks: true, minute: 6, inert: true },
    { key: 'news', asks: false, minute: 7 },
    { key: 'news-read', asks: false, minute: 6, read: true },
    { key: 'put-away', asks: true, minute: 7, archived: true },
    { key: 'theirs', asks: true, minute: 7, to: OTHER },
  ]

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    const when = (on: boolean | undefined) => (on ? DONE : null)
    for (const row of ROWS) {
      const to = row.to ?? ME
      await as(to, () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, payload,
                                   updated_at, read_at, resolved_at, inert_at, archived_at)
          values (${COUNT_ORG}, ${to}, 'annotation.assigned_to_you', 'project', 'p', ${`${COUNT_ORG}/${row.key}`}, ${row.asks},
                  ${JSON.stringify(row.dueOn ? { dueOn: row.dueOn } : {})}::jsonb, timestamptz '2026-12-20 10:00:00+00' + ${row.minute}::int * interval '1 minute',
                  ${when(row.read)}::timestamptz, ${when(row.resolved)}::timestamptz, ${when(row.inert)}::timestamptz, ${when(row.archived)}::timestamptz)`)
      )
    }
  })

  afterAll(async () => {
    await withPlatformAccess('inbox counts spec cleanup', () => db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${COUNT_ORG}`))
  })

  const keysOf = (rows: readonly { groupKey: string }[]) => rows.map((row) => row.groupKey.split('/').at(-1))
  const list = (filter: import('./repository').InboxListFilter) =>
    as(ME, () => repo.listInboxItems(COUNT_ORG, ME, { filter, limit: 100, types: repo.EVERY_INBOX_TYPE }))
  const UNREAD_NEWS = ['news']
  const WAITING = ['due-first', 'due-next-newer', 'due-next', 'due-later', 'undated-new', 'undated-old', 'due-nonsense']

  it('lists what waits by its due day, then the undated newest first', async () => {
    expect(keysOf(await list('requests'))).toEqual(WAITING)
    expect(keysOf(await list('pending'))).toEqual(WAITING)
  })

  /** No row here names who asked, so they all wait for the one the agent stands for. */
  const ASKERS = 1

  it('counts each list as long as it is, and the bell as who waits and the unread news', async () => {
    const counts = await as(ME, () => repo.countInboxFilters(COUNT_ORG, ME, repo.EVERY_INBOX_TYPE))
    expect(counts).toEqual({ requests: (await list('requests')).length, news: (await list('news')).length, unread: UNREAD_NEWS.length, later: 0 })
    expect(counts.requests + counts.news).toBe((await list('all')).length)
    expect(await as(ME, () => repo.countInboxBadge(COUNT_ORG, ME, repo.EVERY_INBOX_TYPE))).toEqual({ pending: ASKERS, unread: counts.unread })
  })

  it('counts what waits by the kind of work, for this person in this office alone', async () => {
    const waiting = (organizationId: string, userId: string) =>
      as(userId, () => repo.countRequestsByWork(organizationId, userId, { types: repo.EVERY_INBOX_TYPE }))
    expect(await waiting(COUNT_ORG, ME)).toEqual({ reviews: 0, taskRuns: 0, otherRequests: 0 })
    await as(ME, () => db.execute(sql`update inbox_items set type = 'document.review_requested' where group_key = ${`${COUNT_ORG}/due-first`}`))
    await as(ME, () => db.execute(sql`update inbox_items set type = 'task_run.waiting' where group_key in (${`${COUNT_ORG}/due-next`}, ${`${COUNT_ORG}/news`})`))
    expect(await waiting(COUNT_ORG, ME)).toEqual({ reviews: 1, taskRuns: 1, otherRequests: 0 })
    expect(await waiting(COUNT_ORG, OTHER)).toEqual({ reviews: 0, taskRuns: 0, otherRequests: 0 })
    expect(await waiting(ORG, ME)).toEqual({ reviews: 0, taskRuns: 0, otherRequests: 0 })
    await as(ME, () => db.execute(sql`update inbox_items set type = 'annotation.assigned_to_you' where organization_id = ${COUNT_ORG}`))
  })

  it('lists what came since a day, read in the office’s time zone', async () => {
    const came = async (day: string, timeZone: string) =>
      (await as(ME, () => repo.listInboxItems(COUNT_ORG, ME, { filter: 'all', limit: 100, types: repo.EVERY_INBOX_TYPE, since: { day, timeZone } }))).length
    const all = (await list('all')).length
    expect(await came('2026-12-20', 'Europe/Vienna')).toBe(all)
    expect(await came('2026-12-21', 'Europe/Vienna')).toBe(0)
    expect(await came('2026-12-21', 'Pacific/Kiritimati')).toBe(all)
  })

  it('pages through what waits without losing or repeating a row', async () => {
    for (const size of [1, 2, 3]) {
      const seen: (string | undefined)[] = []
      let cursor: import('./repository').InboxCursor | null = null
      for (let guard = 0; guard < 20; guard++) {
        const page = await as(ME, () => repo.listInboxItems(COUNT_ORG, ME, { filter: 'requests', cursor, limit: size, types: repo.EVERY_INBOX_TYPE }))
        seen.push(...keysOf(page))
        const last = page.at(-1)
        if (page.length < size || !last?.listedAtMicros) break
        cursor = { micros: last.listedAtMicros, id: last.id, due: last.listedDue }
      }
      expect(seen, `page size ${size}`).toEqual(WAITING)
    }
  })

  it('reads all the news at once, however many pages it has, and leaves what waits, what is archived and what came later', async () => {
    const [newest] = (await list('news')).filter((row) => row.groupKey.endsWith('/news'))
    const early = new Date(newest!.updatedAt.getTime() - 1)
    const readUpTo = (at: Date) => as(ME, () => repo.markInboxNewsRead(COUNT_ORG, ME, at, repo.EVERY_INBOX_TYPE))
    await readUpTo(early)
    expect((await as(ME, () => repo.countInboxBadge(COUNT_ORG, ME, repo.EVERY_INBOX_TYPE))).unread).toBe(1)
    const unopened = async (filter: 'news' | 'requests') => (await list(filter)).filter((row) => row.readAt === null && row.inertAt === null).length
    const waiting = await unopened('requests')
    expect(await readUpTo(newest!.updatedAt)).toBe(1)
    expect(keysOf((await list('archived')).filter((row) => row.readAt === null)).sort()).toEqual(['gone', 'put-away', 'settled'])
    expect(await unopened('news')).toBe(0)
    expect(await unopened('requests')).toBe(waiting)
    expect(await as(ME, () => repo.countInboxBadge(COUNT_ORG, ME, repo.EVERY_INBOX_TYPE))).toEqual({ pending: ASKERS, unread: 0 })
    expect(await as(OTHER, () => repo.countInboxBadge(COUNT_ORG, OTHER, repo.EVERY_INBOX_TYPE))).toEqual({ pending: 1, unread: 0 })
  })
})

describe.skipIf(!url)('rows a closed mark settled, against Postgres', () => {
  it('ask again once it is reopened; one settled before the closing, or in another office, does not', async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { withTenant, withPlatformAccess } = await import('@/lib/db/tenant-context')
    const db = (await import('@/lib/db')).getDb()
    const repo = await import('./repository')
    const [office, elsewhere] = [`${ORG}_reopen`, `${ORG}_reopen_elsewhere`]
    const closedAt = new Date('2026-12-22T08:00:00.000Z')
    const asMe = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: ME }, run)
    const settle = (organizationId: string, key: string, at: string) =>
      asMe(organizationId, () =>
        db.execute(sql`
          insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, anchor_id, group_key, actionable, resolved_at)
          values (${organizationId}, ${ME}, 'annotation.assigned_to_you', 'document', 'doc-1', 'mark-1', ${`${organizationId}:${key}`}, true, ${at}::timestamptz)`)
      )
    const open = (organizationId: string) =>
      asMe(organizationId, async () => {
        const rows = await repo.listInboxItems(organizationId, ME, { limit: 10, types: repo.EVERY_INBOX_TYPE })
        return rows.filter((row) => row.resolvedAt === null).map((row) => row.groupKey)
      })
    try {
      await settle(office, 'before', '2026-12-22T07:59:59Z')
      await settle(office, 'with', '2026-12-22T08:00:00.040Z')
      await settle(elsewhere, 'with', '2026-12-22T08:00:00.040Z')
      const recipients = await asMe(office, () =>
        repo.reopenItemsAnchoredOn({ organizationId: office, types: ['annotation.assigned_to_you'], anchorId: 'mark-1', resolvedSince: closedAt })
      )
      expect(recipients).toEqual([ME])
      expect(await open(office)).toEqual([`${office}:with`])
      expect(await open(elsewhere)).toEqual([])
    } finally {
      await withPlatformAccess('reopened inbox rows spec cleanup', () =>
        db.execute(sql`DELETE FROM inbox_items WHERE organization_id IN (${office}, ${elsewhere})`)
      )
    }
  })
})

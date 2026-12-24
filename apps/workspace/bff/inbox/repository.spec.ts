/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/pg-proxy'

interface CapturedQuery {
  sql: string
  params: unknown[]
}

const captured: CapturedQuery[] = []

const proxyDb = drizzle(async (sql, params) => {
  captured.push({ sql, params })
  return { rows: [] }
})

vi.mock('@/lib/db', () => ({ getDb: () => proxyDb }))

import {
  EVERY_INBOX_TYPE,
  archiveInboxItemsOfType,
  countInboxBadge,
  countInboxFilters,
  listInboxItems,
  markAnchorItemsRead,
  markInboxItemsUnread,
  unarchiveInboxItem,
  findLiveInboxGroupKeys,
  listTouchedOfType,
  markAllInboxItemsRead,
  markInboxItemsRead,
  markResourceItemsRead,
  resolveOpenItemsAnchoredOn,
  resolveOpenItemsAnchoredUnder,
  resolveOpenItemsOfType,
  markItemsInertAnchoredOn,
  upsertInboxItem,
  upsertInboxItems,
} from './repository'

import type { NewInboxItem } from '@/lib/db/schema/inbox'

function onlyQuery(): CapturedQuery {
  expect(captured).toHaveLength(1)
  return captured[0]
}

function conflictSet(sql: string): string {
  const match = /do update set ([\s\S]+?) returning /.exec(sql)
  expect(match, sql).not.toBeNull()
  return match![1]
}

function assignedColumns(sql: string): string[] {
  return [...conflictSet(sql).matchAll(/"([a-z_]+)" = /g)].map((match) => match[1])
}

function newItem(overrides: Partial<NewInboxItem> = {}): NewInboxItem {
  return {
    organizationId: 'org_1',
    recipientUserId: 'user_me',
    type: 'conversation.activity',
    resourceType: 'conversation',
    resourceId: 'c1',
    groupKey: 'conversation.activity:conversation:c1',
    actionable: false,
    actorUserId: 'u_bob',
    anchorId: 'msg_9',
    payload: { subject: 'Atrium' },
    ...overrides,
  }
}

beforeEach(() => {
  captured.length = 0
})

describe('mark-read — reading a group spends its counter', () => {
  const paths: ReadonlyArray<{ name: string; run: () => Promise<number> }> = [
    {
      name: 'markInboxItemsRead',
      run: () => markInboxItemsRead('org_1', 'user_me', ['item_1'], EVERY_INBOX_TYPE),
    },
    {
      name: 'markAllInboxItemsRead',
      run: () => markAllInboxItemsRead('org_1', 'user_me', EVERY_INBOX_TYPE),
    },
    {
      name: 'markResourceItemsRead',
      run: () => markResourceItemsRead('org_1', 'user_me', 'conversation', 'c1'),
    },
    {
      name: 'markAnchorItemsRead',
      run: () => markAnchorItemsRead('org_1', 'user_me', 'document', 'doc_1', 'mark_4', EVERY_INBOX_TYPE),
    },
  ]

  for (const { name, run } of paths) {
    it(`${name} writes count = 0 in the same statement as read_at`, async () => {
      await run()

      const { sql, params } = onlyQuery()
      expect(sql).toContain('set "count" = $1, "read_at" = $2')
      expect(params[0]).toBe(0)
    })
  }
})

describe('upsertInboxItems — the batch fold matches the single-row fold', () => {
  const fanOut = [newItem(), newItem({ recipientUserId: 'user_you' })]

  it('takes the newest actor and anchor from the row being inserted', async () => {
    await upsertInboxItems(fanOut)

    const set = conflictSet(onlyQuery().sql)
    expect(set).toContain('"actor_user_id" = excluded.actor_user_id')
    expect(set).toContain('"anchor_id" = excluded.anchor_id')
  })

  it('MERGES the incoming payload into the stored one instead of replacing it', async () => {
    await upsertInboxItems(fanOut)

    const set = conflictSet(onlyQuery().sql)
    expect(set).toContain('"payload" = "inbox_items"."payload" || excluded.payload')
    expect(set).not.toMatch(/"payload" = excluded\.payload/)
  })

  it('assigns exactly the columns the single-row upsert assigns', async () => {
    await upsertInboxItems(fanOut)
    const batch = assignedColumns(onlyQuery().sql)

    captured.length = 0
    await upsertInboxItem(newItem())
    const single = assignedColumns(onlyQuery().sql)

    expect(batch).toEqual(single)
    expect(batch).toContain('actor_user_id')
    expect(batch).toContain('anchor_id')
    expect(batch).toContain('payload')
  })

  it('increments the counter and revives the row, in both folds', async () => {
    await upsertInboxItems(fanOut)
    const batchSet = conflictSet(onlyQuery().sql)

    captured.length = 0
    await upsertInboxItem(newItem())
    const singleSet = conflictSet(onlyQuery().sql)

    for (const set of [batchSet, singleSet]) {
      expect(set).toContain('"count" = "inbox_items"."count" + excluded.count')
      expect(set).toContain('"read_at" = ')
      expect(set).toContain('"resolved_at" = ')
      expect(set).toContain('"archived_at" = ')
      expect(set).toContain('"inert_at" = ')
    }
  })

  it('does not touch the database for an empty fan-out', async () => {
    expect(await upsertInboxItems([])).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

describe('findLiveInboxGroupKeys — the fire-once probe', () => {
  it('asks only about UNARCHIVED rows, which is what re-arms a later crossing', async () => {
    await findLiveInboxGroupKeys('org_1', [
      { recipientUserId: 'user_admin', groupKey: 'storage.quota_warning:organization:org_1:80' },
    ])

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"archived_at" is null')
    expect(sql).toContain('"organization_id" = $1')
    expect(params).toEqual([
      'org_1',
      'user_admin',
      'storage.quota_warning:organization:org_1:80',
    ])
  })

  it('pairs each recipient with its own group key rather than crossing them', async () => {
    await findLiveInboxGroupKeys('org_1', [
      { recipientUserId: 'user_a', groupKey: 'k_a' },
      { recipientUserId: 'user_b', groupKey: 'k_b' },
    ])

    const { sql, params } = onlyQuery()
    expect(sql).toContain('or')
    expect(params).toEqual(['org_1', 'user_a', 'k_a', 'user_b', 'k_b'])
  })

  it('issues no statement at all for an empty target list', async () => {
    expect(await findLiveInboxGroupKeys('org_1', [])).toEqual(new Set())
    expect(captured).toHaveLength(0)
  })
})

describe('archiveInboxItemsOfType — retiring a condition that no longer holds', () => {
  it('archives every live row of the type when no bucket survives', async () => {
    await archiveInboxItemsOfType('org_1', 'storage.quota_warning')

    const { sql, params } = onlyQuery()
    expect(sql).toContain('set "archived_at" = $1')
    expect(sql).toContain('"archived_at" is null')
    expect(params.slice(1)).toEqual(['org_1', 'storage.quota_warning'])
  })

  it('spares the surviving bucket, so an escalation replaces rather than duplicates', async () => {
    await archiveInboxItemsOfType('org_1', 'storage.quota_warning', { exceptAnchorId: '90' })

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"anchor_id" is null or')
    expect(sql).toContain('"anchor_id" <> ')
    expect(params).toContain('90')
  })
})

describe('markItemsInertAnchoredOn', () => {
  beforeEach(() => {
    captured.length = 0
  })

  it('turns every live item of the named types on one anchor inert, for everyone, and wipes what it quoted', async () => {
    await markItemsInertAnchoredOn({
      organizationId: 'org_1',
      types: ['agent.asks_you', 'annotation.activity'],
      anchorId: 'ann_1',
    })

    const { sql, params } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set /)
    expect(sql).toContain('"inert_at" = $')
    expect(sql).toContain('"payload" = $')
    expect(sql).toContain('"organization_id" = $')
    expect(sql).toContain('"type" in ($')
    expect(sql).toContain('"anchor_id" = $')
    expect(sql).toContain('"inert_at" is null')
    expect(sql).not.toContain('"recipient_user_id" = $')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'agent.asks_you', 'piloti.asks_you', 'annotation.activity', 'ann_1']))
  })

  it('turns one recipient’s items inert, and nobody else’s, when one is named', async () => {
    await markItemsInertAnchoredOn({
      organizationId: 'org_1',
      types: ['annotation.mentioned'],
      anchorId: 'ann_1',
      recipientUserId: 'user_anna',
    })

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"recipient_user_id" = $')
    expect(sql).toContain('"payload" = $')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'annotation.mentioned', 'ann_1', 'user_anna']))
  })

  it('keeps the open items anchored on what still holds', async () => {
    await resolveOpenItemsOfType({ organizationId: 'org_1', types: ['base_knowledge.new_edition'], keepAnchors: ['önorm b 1600@2025-01-01'] })

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"anchor_id" is null or "inbox_items"."anchor_id" not in ($')
    expect(params).toEqual(expect.arrayContaining(['önorm b 1600@2025-01-01']))
  })

  it('touches nothing for an empty type list', async () => {
    expect(await markItemsInertAnchoredOn({ organizationId: 'org_1', types: [], anchorId: 'ann_1' })).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

describe('resolveOpenItemsAnchoredOn', () => {
  beforeEach(() => {
    captured.length = 0
  })

  it('resolves the open items of the named types on one anchor, in one organization, for everyone', async () => {
    await resolveOpenItemsAnchoredOn({
      organizationId: 'org_1',
      types: ['agent.asks_you'],
      anchorId: 'ann_1',
    })

    const { sql, params } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set "resolved_at" = /)
    expect(sql).toContain('"organization_id" = $')
    expect(sql).toContain('"type" in ($')
    expect(sql).toContain('"anchor_id" = $')
    expect(sql).toContain('"resolved_at" is null')
    expect(sql).not.toContain('"recipient_user_id" = $')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'agent.asks_you', 'piloti.asks_you', 'ann_1']))
  })

  it('narrows to one recipient when one is named', async () => {
    await resolveOpenItemsAnchoredOn({
      organizationId: 'org_1',
      types: ['agent.asks_you'],
      anchorId: 'ann_1',
      recipientUserId: 'user_me',
    })

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"recipient_user_id" = $')
    expect(params).toContain('user_me')
  })

  it('touches nothing for an empty type list', async () => {
    expect(await resolveOpenItemsAnchoredOn({ organizationId: 'org_1', types: [], anchorId: 'a' })).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

describe('resolveOpenItemsAnchoredUnder', () => {
  beforeEach(() => {
    captured.length = 0
  })

  it('resolves the open items whose anchor begins with the prefix, taking its wildcards literally', async () => {
    await resolveOpenItemsAnchoredUnder({ organizationId: 'org_1', types: ['cad.computer_outdated'], anchorPrefix: 'dev_7:' })

    const { sql, params } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set "resolved_at" = /)
    expect(sql).toContain('"organization_id" = $')
    expect(sql).toContain('"anchor_id" LIKE $')
    expect(sql).toContain('"resolved_at" is null')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'cad.computer_outdated', 'dev\\_7:%']))
  })

  it('touches nothing for an empty type list', async () => {
    expect(await resolveOpenItemsAnchoredUnder({ organizationId: 'org_1', types: [], anchorPrefix: 'a' })).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

describe('markAnchorItemsRead — opening one mark reads its news, and only its news', () => {
  it('reads the recipient’s informational items on that mark of that document, in the types they may see', async () => {
    await markAnchorItemsRead('org_1', 'user_me', 'document', 'doc_1', 'mark_4', ['annotation.activity'])

    const { sql, params } = onlyQuery()
    expect(sql).toContain('"recipient_user_id" = $')
    expect(sql).toContain('"resource_type" = $')
    expect(sql).toContain('"resource_id" = $')
    expect(sql).toContain('"anchor_id" = $')
    expect(sql).toContain('"actionable" = $')
    expect(sql).toContain('"read_at" is null')
    expect(sql).toContain('"type" in ($')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'user_me', 'document', 'doc_1', 'mark_4', false, 'annotation.activity']))
  })
})

describe('markInboxItemsUnread', () => {
  it('clears read_at on the recipient’s own live rows, and leaves the counter as reading left it', async () => {
    await markInboxItemsUnread('org_1', 'user_me', ['item_1'], EVERY_INBOX_TYPE)

    const { sql } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set "read_at" = \$1 where/)
    expect(sql).not.toContain('"count"')
    expect(sql).toContain('"recipient_user_id" = $')
    expect(sql).toContain('"read_at" is not null')
    expect(sql).toContain('"archived_at" is null')
    expect(sql).toContain('"inert_at" is null')
  })

  it('touches nothing for no ids', async () => {
    expect(await markInboxItemsUnread('org_1', 'user_me', [], EVERY_INBOX_TYPE)).toBe(0)
    expect(captured).toHaveLength(0)
  })
})

describe('unarchiveInboxItem', () => {
  it('takes one archived row of the recipient’s out of the archive', async () => {
    await unarchiveInboxItem('org_1', 'user_me', 'item_1', ['annotation.activity'])

    const { sql } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set "archived_at" = \$1 where/)
    expect(sql).toContain('"recipient_user_id" = $')
    expect(sql).toContain('"archived_at" is not null')
    expect(sql).toContain('"type" in ($')
  })
})

describe('listInboxItems — the filters and the page after a cursor', () => {
  const where = (sql: string) => sql.slice(sql.indexOf(' where '), sql.indexOf(' order by '))

  it('„requests“ is an open request: actionable, unresolved, not redacted, not archived', async () => {
    await listInboxItems('org_1', 'user_me', { filter: 'requests', types: EVERY_INBOX_TYPE })
    const clause = where(onlyQuery().sql)
    expect(clause).toContain("end) = 'todo')")
    expect(clause).not.toContain('"read_at"')
  })

  it('„unread“ is not opened yet and not redacted, whatever it asks', async () => {
    await listInboxItems('org_1', 'user_me', { filter: 'unread', types: EVERY_INBOX_TYPE })
    const clause = where(onlyQuery().sql)
    expect(clause).toContain('"read_at" is null')
    expect(clause).toContain("end) = 'news')")
    expect(clause).toContain("end) = 'todo')")
  })

  it('„archived“ is only what was put away', async () => {
    await listInboxItems('org_1', 'user_me', { filter: 'archived', types: EVERY_INBOX_TYPE })
    expect(where(onlyQuery().sql)).toContain('"archived_at" is not null')
  })

  it('a cursor reads strictly after the row it names, to the stored microsecond, on the bare indexed column', async () => {
    await listInboxItems('org_1', 'user_me', {
      cursor: { micros: '1790848800123456', id: '00000000-0000-4000-8000-000000000001' },
      limit: 51,
      types: EVERY_INBOX_TYPE,
    })
    const { sql, params } = onlyQuery()
    expect(sql).toContain(
      `("inbox_items"."updated_at", "inbox_items"."id") < (timestamptz 'epoch' + $`,
    )
    expect(sql).toMatch(/order by "inbox_items"\."updated_at" desc, "inbox_items"\."id" desc limit \$/)
    expect(sql).not.toContain('date_trunc')
    expect(sql).toContain('(extract(epoch from "inbox_items"."updated_at") * 1000000)::bigint::text')
    expect(params).toEqual(expect.arrayContaining(['1790848800123456', '00000000-0000-4000-8000-000000000001', 51]))
  })
})

describe('countInboxFilters', () => {
  it('counts what waits, the news, the unread and what was put off in one statement over every row not put away', async () => {
    await countInboxFilters('org_1', 'user_me', EVERY_INBOX_TYPE)
    const { sql } = onlyQuery()
    expect(sql.match(/count\(distinct coalesce\("inbox_items"\."matter_key", "inbox_items"\."group_key"\)\) filter/g)).toHaveLength(4)
    expect(sql).toContain('"archived_at" is null')
  })
})

describe('countInboxBadge', () => {
  it('counts who waits, not how much they ask, with what nobody asked for as one', async () => {
    await countInboxBadge('org_1', 'user_me', EVERY_INBOX_TYPE)
    const { sql, params } = onlyQuery()
    expect(sql).toContain('count(distinct coalesce("inbox_items"."asked_by", \'\')) filter')
    for (const column of ['organization_id', 'recipient_user_id']) expect(sql).toContain(`"inbox_items"."${column}" = $`)
    expect(params).toEqual(expect.arrayContaining(['org_1', 'user_me']))
  })
})

describe('listTouchedOfType — the rows a burst is made of', () => {
  it('asks for one person’s rows of one type, whatever became of them, in the window, newest first and bounded', async () => {
    const from = new Date('2026-10-18T04:35:00.000Z')
    const to = new Date('2026-10-18T04:45:05.000Z')
    await listTouchedOfType('org_1', 'user_me', 'annotation.assigned_to_you', { from, to }, 51)

    const { sql, params } = onlyQuery()
    for (const column of ['organization_id', 'recipient_user_id']) expect(sql).toContain(`"inbox_items"."${column}" = $`)
    expect(sql).toContain('"inbox_items"."type" in ($')
    for (const state of ['read_at', 'archived_at', 'resolved_at', 'inert_at']) expect(sql).not.toContain(`"inbox_items"."${state}"`)
    expect(sql).toContain('"inbox_items"."updated_at" >= $')
    expect(sql).toContain('"inbox_items"."updated_at" <= $')
    expect(sql).toMatch(/order by "inbox_items"."updated_at" desc limit \$\d+/)
    expect(params).toEqual(expect.arrayContaining(['org_1', 'user_me', 'annotation.assigned_to_you', 51]))
  })
})

describe('resolveOpenItemsOfType', () => {
  beforeEach(() => {
    captured.length = 0
  })

  it('resolves every open item of the named types in one organization, whatever its anchor', async () => {
    await resolveOpenItemsOfType({ organizationId: 'org_1', types: ['base_knowledge.new_edition'] })

    const { sql, params } = onlyQuery()
    expect(sql).toMatch(/^update "inbox_items" set "resolved_at" = /)
    expect(sql).toContain('"organization_id" = $')
    expect(sql).toContain('"type" in ($')
    expect(sql).toContain('"resolved_at" is null')
    expect(sql).not.toContain('"anchor_id"')
    expect(params).toEqual(expect.arrayContaining(['org_1', 'base_knowledge.new_edition']))
  })

  it('touches nothing for an empty type list', async () => {
    expect(await resolveOpenItemsOfType({ organizationId: 'org_1', types: [] })).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

/**
 * @vitest-environment node
 *
 * bash scripts/rls-test-db.sh --only bff/inbox/deleted-projects.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const publishToUsers = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@/lib/events/bus', () => ({ publishToUsers }))
vi.mock('@/lib/realtime/door-events', () => ({ publishProjectChanged: vi.fn(), publishProjectListChanged: vi.fn() }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_inbox_deleted_${STAMP}`
const CLARA = 'user_inbox_deleted_clara'
const EARLIER = '2026-10-01 10:00:00+00'

describe.skipIf(!url)('the inbox and a deleted project', () => {
  let inbox: typeof import('./repository')
  let projects: typeof import('@/lib/projects/deletion-repository')
  let sweeps: typeof import('@/lib/scheduling/sweeps')
  let context: typeof import('@/lib/db/tenant-context')
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let deleted: Parameters<typeof projects.softDeleteProjectAndEnqueue>[0]

  const asClara = <T>(run: () => Promise<T>): Promise<T> => context.withTenant({ organizationId: ORG, userId: CLARA }, run)
  const asPlatform = <T>(run: () => Promise<T>): Promise<T> => context.withPlatformAccess('inbox of deleted projects spec', run)
  const ids = async (query: ReturnType<typeof sql>) => String((await db.execute<{ id: string }>(query))[0]?.id)

  const project = (name: string) =>
    ids(sql`insert into projects (organization_id, name, created_by, collection_name)
            values (${ORG}, ${name}, 'user_anna', ${`proj_${name}_${STAMP}`}) returning id`)
  const document = (projectId: string) =>
    ids(sql`insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome)
            values (${ORG}, ${projectId}::uuid, 'project', ${`${projectId}.pdf`}, gen_random_uuid(), ${`c_${STAMP}`}, 'user_anna', 'completed', 'clean')
            returning id`)
  const item = (says: string, resourceType: string, resourceId: string, ended: { resolved?: string; inert?: string } = {}) =>
    db.execute(sql`
      insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable, payload, resolved_at, inert_at)
      values (${ORG}, ${CLARA}, 'annotation.assigned_to_you', ${resourceType}, ${resourceId}, ${says}, true,
              ${JSON.stringify({ excerpt: says })}::jsonb, ${ended.resolved ?? null}::timestamptz, ${ended.inert ?? null}::timestamptz)`)

  const listed = async (filter: 'all' | 'done') => {
    const rows = await asClara(() => inbox.listInboxItems(ORG, CLARA, { filter, limit: 50, types: inbox.EVERY_INBOX_TYPE }))
    return rows.map((row) => (row.payload as { excerpt?: string }).excerpt).sort()
  }
  const waiting = async () => (await asClara(() => inbox.countInboxFilters(ORG, CLARA, inbox.EVERY_INBOX_TYPE))).requests
  const dailySweep = () => asPlatform(() => sweeps.sweepCollaborationRetention())
  const deleteIt = () => projects.softDeleteProjectAndEnqueue(deleted, 'user_anna', new Date(Date.now() + 86_400_000))

  const untilWaitingForALock = async (sessions: number) => {
    for (let look = 0; look < 200; look += 1) {
      const [row] = await db.execute<{ waiting: number }>(sql`
        select count(distinct pid)::int as waiting from pg_locks join pg_stat_activity using (pid)
        where not granted and datname = current_database()`)
      if (row?.waiting === sessions) return
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error(`expected ${sessions} sessions to wait for a lock`)
  }
  const deleteAsBeforeItemsEndedWithIt = async () => {
    await deleteIt()
    await asClara(() => db.execute(sql`update inbox_items set inert_at = null where inert_at <> ${EARLIER}::timestamptz`))
    publishToUsers.mockClear()
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    inbox = await import('./repository')
    projects = await import('@/lib/projects/deletion-repository')
    sweeps = await import('@/lib/scheduling/sweeps')
  })

  const clear = () =>
    asPlatform(async () => {
      for (const table of ['inbox_items', 'deletion_queue', 'documents', 'projects'])
        await db.execute(sql`delete from ${sql.identifier(table)} where organization_id = ${ORG}`)
    })

  beforeEach(async () => {
    await clear()
    publishToUsers.mockClear()
    await asClara(async () => {
      const gone = await project('gone')
      const kept = await project('kept')
      deleted = { id: gone, name: 'gone', organizationId: ORG, collectionName: `proj_gone_${STAMP}` }
      await item('open point', 'project', gone)
      await item('note on a drawing', 'document', await document(gone))
      await item('settled before', 'project', gone, { resolved: EARLIER })
      await item('withdrawn before', 'project', gone, { inert: EARLIER })
      await item('open point elsewhere', 'project', kept)
      await item('note elsewhere', 'document', await document(kept))
    })
  })
  afterAll(clear)

  it('asks nobody for anything in it, and leaves the other projects alone', async () => {
    expect(await waiting()).toBe(4)
    await deleteIt()
    expect(await listed('all')).toEqual(['note elsewhere', 'open point elsewhere'])
    expect(await waiting()).toBe(2)
    expect(publishToUsers.mock.calls).toEqual([[[CLARA, CLARA], { kind: 'inbox.changed', pending: -1 }]])
  })

  it('has everything back when it is restored, except what had ended before', async () => {
    await deleteIt()
    expect(await projects.restoreProjectIfPending(deleted.id, ORG)).toBe(true)
    expect(await listed('all')).toEqual(['note elsewhere', 'note on a drawing', 'open point', 'open point elsewhere'])
    expect(await listed('done')).toEqual(['settled before', 'withdrawn before'])
  })

  it('is settled by the daily sweep when it was deleted before items ended with it, and can still be restored', async () => {
    await deleteAsBeforeItemsEndedWithIt()
    expect(await waiting()).toBe(4)
    await dailySweep()
    expect(await waiting()).toBe(2)
    expect(publishToUsers.mock.calls).toEqual([[[CLARA, CLARA], { kind: 'inbox.changed', pending: -1 }]])
    await projects.restoreProjectIfPending(deleted.id, ORG)
    expect(await waiting()).toBe(4)
  })

  it('has everything back when two people had deleted it', async () => {
    await deleteIt()
    await deleteIt()
    await projects.restoreProjectIfPending(deleted.id, ORG)
    expect(await waiting()).toBe(4)
  })

  it('keeps its items through a sweep that meets its restore', async () => {
    await deleteAsBeforeItemsEndedWithIt()
    await asPlatform(() =>
      db.transaction(async (restoring) => {
        await restoring.execute(sql`update deletion_queue set status = 'restored' where entity_id = ${deleted.id}`)
        await dailySweep()
      })
    )
    expect(await waiting()).toBe(4)
  })

  it('has everything back when its restore starts during a sweep', async () => {
    await deleteAsBeforeItemsEndedWithIt()
    const underWay: Promise<unknown>[] = []
    await asPlatform(() =>
      db.transaction(async (holding) => {
        await holding.execute(sql`select 1 from inbox_items where organization_id = ${ORG} and group_key = 'open point' for update`)
        underWay.push(dailySweep())
        await untilWaitingForALock(1)
        underWay.push(projects.restoreProjectIfPending(deleted.id, ORG))
        await untilWaitingForALock(2)
      })
    )
    await Promise.all(underWay)
    expect(await waiting()).toBe(4)
  })

  it('leaves no item behind once it is purged', async () => {
    await asPlatform(() => db.execute(sql`delete from projects where id = ${deleted.id}::uuid`))
    await dailySweep()
    expect([...(await listed('all')), ...(await listed('done'))]).toEqual(['note elsewhere', 'open point elsewhere'])
  })
})

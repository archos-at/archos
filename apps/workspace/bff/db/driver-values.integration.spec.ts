/**
 * @vitest-environment node
 */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { executeRows } from './execute-rows'

const url = process.env.TEST_DATABASE_URL
const AT = new Date('2026-12-06T08:15:30.123Z')

describe.skipIf(!url)('values both clients bind', () => {
  let db: ReturnType<typeof import('./index').getDb>
  let context: typeof import('./tenant-context')
  let raw: import('postgres').Sql

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('./tenant-context')
    db = (await import('./index')).getDb()
    raw = (await import('../../workers/app-database.js')).createSql()
  })

  afterAll(async () => {
    await raw?.end()
    await (await import('./index')).closeDb()
  })

  const read = async (statement: ReturnType<typeof sql>) =>
    executeRows(await context.withPlatformAccess('test', () => db.execute(statement)))[0]

  it('binds a Date the drizzle client compares with an expression', async () => {
    expect(await read(sql`SELECT coalesce(NULL, '2026-12-06T08:15:30.123Z'::timestamptz) = ${AT} AS same`)).toEqual({ same: true })
  })

  it('binds JSON text and a plain object to the same jsonb object, in both clients', async () => {
    const value = { purged: { documents: 2 } }
    const text = JSON.stringify(value)
    const expected = { text: 'object', object: 'object' }

    expect(await read(sql`SELECT jsonb_typeof(${text}::jsonb) AS text, jsonb_typeof(${value}::jsonb) AS object`)).toEqual(expected)
    expect((await raw`SELECT jsonb_typeof(${text}::jsonb) AS text, jsonb_typeof(${raw.json(value)}) AS object`)[0]).toEqual(expected)
  })

  it('adds a folder purge’s counts to the queue row the purger closes', async () => {
    const { purgeFolder } = await import('../../purger/purge-folder.js')
    const { withPlatformScope } = await import('../../workers/platform-scope.js')
    const purged = await withPlatformScope(raw, async (tx) => {
      const [entry] = await tx`
        INSERT INTO deletion_queue (entity_type, entity_id, organization_id, display_name, requested_by, purge_after, payload)
        VALUES ('folder', gen_random_uuid()::text, 'org_driver_values', 'Archiv', 'user_1', now(), '{"name":"Archiv"}')
        RETURNING *`
      await purgeFolder(tx, entry as never, {
        frontendUrl: 'http://frontend',
        internalToken: 'token',
        eraseConversationTraces: async () => ({ traces: 0 }),
        fetchImpl: async () => Response.json({ counts: { documents: 2 }, traceConversationIds: [] }),
      } as never)
      const [row] = await tx`SELECT payload FROM deletion_queue WHERE id = ${(entry as { id: string }).id}`
      return row
    })
    expect(purged).toEqual({ payload: { name: 'Archiv', purged: { documents: 2, tracesErased: 0 } } })
  })
})

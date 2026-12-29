/**
 * @vitest-environment node
 */
import { getTableColumns } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pg-proxy'
import { beforeEach, expect, it, vi } from 'vitest'

const office = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ getDb: () => office.db }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_tenant: unknown, run: () => unknown) => run(), withPlatformAccess: vi.fn() }))

import { fileServerCalls, type FileServer } from '@/lib/db/schema/file-servers'
import * as calls from './call-repository'
import { lostCall } from './errors'

const NOW = new Date('2026-12-28T10:00:00Z')
const SERVER = { id: 'server_1', organizationId: 'org_1' } as FileServer
const CALL = 'call_1'

const said: { sql: string; params: unknown[] }[] = []
const lost: object[] = [{ id: CALL, tool: 'list', givenAgain: false }, { id: 'call_2', tool: 'save', givenAgain: false }]
const asRow = (call: object) => Object.keys(getTableColumns(fileServerCalls)).map((column) => (call as Record<string, unknown>)[column] ?? NOW.toISOString())

beforeEach(() => {
  said.length = 0
  const db = drizzle(async (sql, params) => {
    said.push({ sql, params })
    return { rows: sql.startsWith('select') ? lost.map(asRow) : [] }
  })
  office.db = Object.assign(db, {
    transaction: (run: (tx: unknown) => unknown) => run(db),
    execute: async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
      said.push(new PgDialect().sqlToQuery(query))
      return [{ id: CALL }]
    },
  })
})

it.each<[string, number, () => Promise<unknown>]>([
  ['claimCalls', 2, () => calls.claimCalls(SERVER, 4, NOW)],
  ['returnUndelivered', 1, () => calls.returnUndelivered(SERVER, [CALL])],
  ['finishCall', 1, () => calls.finishCall(SERVER, CALL, { outcome: 'failed', error: lostCall('list') }, NOW)],
  ['settleLost', 3, () => calls.settleLost(SERVER, [], NOW, lostCall)],
  ['runningCall', 1, () => calls.runningCall(SERVER, CALL)],
  ['openCallsOf', 1, () => calls.openCallsOf(SERVER, SERVER.id)],
  ['attachFile', 1, () => calls.attachFile(SERVER, CALL, { fileId: 'file_1', size: 1, sha256: 'a' })],
  ['noteRefused', 1, () => calls.noteRefused(SERVER, CALL, 'quota')],
])('%s names the office in every statement it sends', async (_name, statements, run) => {
  await run()
  expect(said).toHaveLength(statements)
  for (const { sql, params } of said) {
    expect(sql).toMatch(/where [^]*organization_id"? = \$/i)
    expect(params).toContain(SERVER.organizationId)
  }
})

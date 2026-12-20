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
const pages: unknown[][][] = []

const proxyDb = drizzle(async (sql, params) => {
  captured.push({ sql, params })
  return { rows: pages.shift() ?? [] }
})

let currentDb: unknown = proxyDb
vi.mock('@/lib/db', () => ({ getDb: () => currentDb }))

import { TransactionRollbackError, type SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import {
  findPreviousVersion,
  swapVersionContent,
  insertDocumentVersion,
  insertPublishedVersion,
  promoteVersionToPublished,
} from './version-repository'

function onlyQuery(): CapturedQuery {
  expect(captured).toHaveLength(1)
  return captured[0]
}

beforeEach(() => {
  captured.length = 0
  pages.length = 0
  currentDb = proxyDb
})

function fakeTransactionalDb(updateResults: unknown[][], highest: number | string | null = null) {
  const statements: string[] = []
  const inserted: Array<Record<string, unknown>> = []
  const tx = {
    rollback: () => {
      throw new TransactionRollbackError()
    },
    execute: async (query: { queryChunks?: unknown[] }) => {
      statements.push(`EXECUTE ${JSON.stringify(query.queryChunks ?? query)}`)
      return []
    },
    select: () => ({
      from: () => ({
        where: async () => {
          statements.push('SELECT max')
          return [{ highest }]
        },
      }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        returning: async () => {
          statements.push('INSERT')
          inserted.push(values)
          return [{ id: 'ver_new', ...values }]
        },
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => {
          const result = updateResults.shift() ?? []
          statements.push('UPDATE')
          const settled = Promise.resolve(result)
          return Object.assign(settled, { returning: async () => result })
        },
      }),
    }),
  }
  return {
    statements,
    inserted,
    db: { transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
  }
}

const NEW_VERSION = {
  organizationId: 'org_1',
  documentId: 'doc_1',
  projectId: 'proj_1',
  state: 'published' as const,
  fileId: '00000000-0000-4000-8000-0000000000a3',
  createdBy: 'user_1',
  approvedBy: 'user_1',
  approvedAt: new Date(),
}

describe('the version number is allocated under a per-document lock', () => {
  it('locks, reads the highest number, then inserts — in one transaction (plain insert)', async () => {
    const fake = fakeTransactionalDb([], '2')
    currentDb = fake.db

    await insertDocumentVersion({ ...NEW_VERSION, state: 'draft' })

    expect(fake.statements).toHaveLength(3)
    expect(fake.statements[0]).toContain('pg_advisory_xact_lock')
    expect(fake.statements[0]).toContain('document_versions:doc_1')
    expect(fake.statements[1]).toBe('SELECT max')
    expect(fake.statements[2]).toBe('INSERT')
    expect(fake.inserted[0].versionNumber).toBe(3)
  })

  it('takes the lock BEFORE the supersede on a born-published insert', async () => {
    const fake = fakeTransactionalDb([[{ id: 'ver_old' }], []], 4)
    currentDb = fake.db

    const outcome = await insertPublishedVersion(NEW_VERSION)

    expect(fake.statements[0]).toContain('pg_advisory_xact_lock')
    expect(fake.statements[1]).toBe('SELECT max')
    expect(fake.statements.slice(2)).toEqual(['UPDATE', 'INSERT', 'UPDATE'])
    expect(outcome.version.versionNumber).toBe(5)
    expect(outcome.superseded).toEqual([{ id: 'ver_old' }])
  })

  it('numbers the first version of a document 1', async () => {
    const fake = fakeTransactionalDb([], null)
    currentDb = fake.db
    await insertDocumentVersion({ ...NEW_VERSION, state: 'draft' })
    expect(fake.inserted[0].versionNumber).toBe(1)
  })

  it('does not share its lock key with the storage quota', async () => {
    const fake = fakeTransactionalDb([], null)
    currentDb = fake.db
    await insertDocumentVersion({ ...NEW_VERSION, state: 'draft' })
    expect(fake.statements[0]).not.toContain('storage_quota:')
  })
})

describe('promoteVersionToPublished — the loser of a publish race', () => {
  it('reports a lost compare-and-swap as null (the 409), not as a thrown rollback (a 500)', async () => {
    const fake = fakeTransactionalDb([[{ id: 'ver_old' }], []])
    currentDb = fake.db

    await expect(
      promoteVersionToPublished('ver_new', 'doc_1', 'org_1', { state: 'draft', round: 'none' }, {}),
    ).resolves.toBeNull()
    expect(fake.statements).toEqual(['UPDATE', 'UPDATE'])
  })

  it('still returns the published version and the superseded one when it wins', async () => {
    const fake = fakeTransactionalDb([[{ id: 'ver_old' }], [{ id: 'ver_new' }], []])
    currentDb = fake.db

    await expect(
      promoteVersionToPublished('ver_new', 'doc_1', 'org_1', { state: 'draft', round: 'none' }, {}),
    ).resolves.toEqual({ version: { id: 'ver_new' }, superseded: [{ id: 'ver_old' }] })
    expect(fake.statements).toEqual(['UPDATE', 'UPDATE', 'UPDATE'])
  })

  it('lets a real database failure through rather than calling it a lost race', async () => {
    currentDb = {
      transaction: async () => {
        throw new Error('connection reset')
      },
    }
    await expect(
      promoteVersionToPublished('ver_new', 'doc_1', 'org_1', { state: 'draft', round: 'none' }, {}),
    ).rejects.toThrow('connection reset')
  })
})

describe('findPreviousVersion — the diff base', () => {
  it('asks for the highest version below the given number, newest first, one row', async () => {
    const result = await findPreviousVersion('doc_1', 'org_1', 201)

    expect(result).toBeNull()
    const { sql, params } = onlyQuery()
    expect(sql).toMatch(/"version_number" </)
    expect(sql.toLowerCase()).toContain('order by')
    expect(sql.toLowerCase()).toContain('desc')
    expect(sql.toLowerCase()).toContain('limit')
    expect(params).toContain('doc_1')
    expect(params).toContain('org_1')
    expect(params).toContain(201)
  })
})

describe('swapVersionContent — the swap asserts what was read', () => {
  const dialect = new PgDialect()

  function fakeSwapDb(opts: { swapped: unknown[]; named: boolean }) {
    const wheres: Array<{ sql: string; params: unknown[] }> = []
    const sets: Array<Record<string, unknown>> = []
    const statements: string[] = []
    let updates = 0
    const tx = {
      update: () => ({
        set: (values: Record<string, unknown>) => {
          sets.push(values)
          return {
            where: (condition: SQL) => {
              const rendered = dialect.sqlToQuery(condition)
              wheres.push({ sql: rendered.sql, params: rendered.params })
              statements.push('UPDATE')
              updates += 1
              const result = updates === 1 ? opts.swapped : []
              return Object.assign(Promise.resolve(result), { returning: async () => result })
            },
          }
        },
      }),
      execute: async (query: SQL) => {
        const rendered = dialect.sqlToQuery(query)
        statements.push(rendered.sql.includes('pg_advisory_xact_lock') ? 'LOCK' : 'NAMED CHECK')
        checks.push(rendered)
        return [{ named: opts.named }]
      },
    }
    return {
      wheres,
      sets,
      statements,
      db: { transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
    }
  }

  const checks: Array<{ sql: string; params: unknown[] }> = []
  const OLD_FILE = '00000000-0000-4000-8000-0000000000a1'
  const NEW_FILE = '00000000-0000-4000-8000-0000000000a2'

  const input = {
    versionId: 'ver_1',
    documentId: 'doc_1',
    organizationId: 'org_1',
    expected: { state: 'draft' as const, fileId: OLD_FILE, contentHash: 'sha256:alt' },
    patch: {
      state: 'draft' as const,
      fileId: NEW_FILE,
      contentType: 'text/markdown',
      fileSize: 5,
      contentHash: 'sha256:neu',
    },
    mirrorsItem: false,
  }

  beforeEach(() => {
    checks.length = 0
  })

  it('matches on state, file id AND content hash', async () => {
    const fake = fakeSwapDb({ swapped: [{ id: 'ver_1' }], named: false })
    currentDb = fake.db

    await swapVersionContent(input)

    const [where] = fake.wheres
    expect(where.sql).toMatch(/"state" = \$\d/)
    expect(where.sql).toMatch(/"file_id" = \$\d/)
    expect(where.sql).toMatch(/"content_hash" = \$\d/)
    expect(where.params).toEqual(
      expect.arrayContaining(['ver_1', 'doc_1', 'org_1', 'draft', OLD_FILE, 'sha256:alt']),
    )
  })

  it('matches a row with no stored digest as IS NULL, never as = NULL', async () => {
    const fake = fakeSwapDb({ swapped: [{ id: 'ver_1' }], named: false })
    currentDb = fake.db

    await swapVersionContent({ ...input, expected: { ...input.expected, contentHash: null } })

    expect(fake.wheres[0].sql).toMatch(/"content_hash" is null/i)
  })

  it('reports the loser as a conflict and writes nothing else', async () => {
    const fake = fakeSwapDb({ swapped: [], named: false })
    currentDb = fake.db

    await expect(swapVersionContent({ ...input, mirrorsItem: true })).resolves.toEqual({
      ok: false,
      reason: 'conflict',
    })
    expect(fake.statements).toEqual(['UPDATE'])
  })

  it('mirrors the file onto the item in the same transaction when the version is the item’s bytes', async () => {
    const swapped = { id: 'ver_1', fileId: NEW_FILE, contentType: 'text/markdown', fileSize: 5, contentHash: 'sha256:neu' }
    const fake = fakeSwapDb({ swapped: [swapped], named: false })
    currentDb = fake.db

    await swapVersionContent({ ...input, mirrorsItem: true })

    expect(fake.statements).toEqual(['UPDATE', 'UPDATE', 'NAMED CHECK'])
    expect(fake.sets[1]).toMatchObject({ fileId: NEW_FILE, contentType: 'text/markdown', fileSize: 5, contentHash: 'sha256:neu' })
  })

  it('leaves the item alone when the version is not the item’s bytes', async () => {
    const fake = fakeSwapDb({ swapped: [{ id: 'ver_1', fileId: NEW_FILE }], named: false })
    currentDb = fake.db

    await swapVersionContent(input)

    expect(fake.statements).toEqual(['UPDATE', 'NAMED CHECK'])
  })

  it('takes no storage lock: the service charged the quota when it stored the bytes', async () => {
    const fake = fakeSwapDb({ swapped: [{ id: 'ver_1', fileId: NEW_FILE }], named: false })
    currentDb = fake.db

    await swapVersionContent(input)

    expect(fake.statements).not.toContain('LOCK')
  })

  it('says whether the previous file is still named by a row of the document', async () => {
    currentDb = fakeSwapDb({ swapped: [{ id: 'ver_1' }], named: true }).db
    await expect(swapVersionContent(input)).resolves.toMatchObject({ previousFileUnnamed: false })

    currentDb = fakeSwapDb({ swapped: [{ id: 'ver_1' }], named: false }).db
    await expect(swapVersionContent(input)).resolves.toMatchObject({ previousFileUnnamed: true })

    expect(checks[0].sql).toMatch(/v\.file_id = \$\d/)
    expect(checks[0].sql).toMatch(/d\.file_id = \$\d/)
    expect(checks[0].params).toEqual(expect.arrayContaining(['doc_1', 'org_1', OLD_FILE]))
  })
})

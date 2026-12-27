/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))

import { getDb } from '@/lib/db'
import { getProjectOverviewData } from './overview-query'
import { REVIEWER_READER } from '@/lib/documents/document-reader'

const PROJECT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const ORG_ID = 'org_1'
const OPEN = { hiddenFolderIds: [] as string[], reader: REVIEWER_READER }

const projectRow = {
  id: PROJECT_ID,
  name: 'Haus am See',
  collectionName: `proj_${PROJECT_ID}`,
  createdAt: new Date('2026-08-01T00:00:00Z'),
  profile: null,
  profileDisplay: null,
}

let predicates: SQL[] = []

function recordingDb(results: unknown[][]) {
  let next = 0
  const chain: Record<string, unknown> = {
    select: () => chain,
    from: () => chain,
    where: (condition: SQL) => {
      predicates.push(condition)
      return chain
    },
    orderBy: () => chain,
    limit: () => chain,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(results[next++] ?? []).then(resolve, reject),
  }
  return chain as unknown as ReturnType<typeof getDb>
}

const dialect = new PgDialect()

function compile(predicate: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(predicate)
  return { sql: query.sql, params: query.params }
}

describe('getProjectOverviewData', () => {
  beforeEach(() => {
    predicates = []
    vi.mocked(getDb).mockReturnValue(
      recordingDb([[projectRow], [{ count: 0, totalSize: '0' }], []])
    )
  })

  it('counts only documents on the project shelf', async () => {
    await getProjectOverviewData(PROJECT_ID, ORG_ID, OPEN)

    const stats = compile(predicates[1])
    expect(stats.sql).toContain('"scope"')
    expect(stats.params).toEqual([ORG_ID, 'project', PROJECT_ID, 'active', 'personal'])
  })

  it('asks the count and the list the same question', async () => {
    await getProjectOverviewData(PROJECT_ID, ORG_ID, OPEN)

    expect(compile(predicates[1])).toEqual(compile(predicates[2]))
  })

  it('still scopes both queries to the project and the organization', async () => {
    await getProjectOverviewData(PROJECT_ID, ORG_ID, OPEN)

    for (const predicate of [predicates[1], predicates[2]]) {
      const { sql, params } = compile(predicate)
      expect(sql).toContain('"project_id"')
      expect(sql).toContain('"organization_id"')
      expect(params).toContain(ORG_ID)
    }
  })

  it('hands the overview a profile with its four parts when the intake was never saved', async () => {
    vi.mocked(getDb).mockReturnValue(
      recordingDb([[{ ...projectRow, profile: {} }], [{ count: 0, totalSize: '0' }], []])
    )

    const data = await getProjectOverviewData(PROJECT_ID, ORG_ID, OPEN)

    expect(data?.profile).toEqual({ facts: {}, goals: {}, unknowns: [], assumptions: {} })
  })
})

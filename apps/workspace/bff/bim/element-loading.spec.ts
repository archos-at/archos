/**
 * @vitest-environment node
 */

import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const read = vi.hoisted(() => ({ where: [] as unknown[], rows: [] as unknown[] }))

vi.mock('@/lib/db', () => {
  const query = {
    from: () => query,
    where: (condition: unknown) => {
      read.where.push(condition)
      return query
    },
    orderBy: () => query,
    limit: async () => read.rows,
  }
  return { getDb: () => ({ select: () => query }) }
})
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, run: () => unknown) => run() }))

const { loadBimRooms } = await import('./element-loading')

beforeEach(() => {
  read.where = []
  read.rows = []
})

describe('the rooms of a model', () => {
  it('are asked for as rooms, so the row limit counts rooms and not every element before them', async () => {
    read.rows = [{ globalId: 'room-1', expressId: 60_001, ifcType: 'IfcSpace', name: 'Büro' }]

    const { elements, truncated } = await loadBimRooms('model-1', 'org-1')

    expect(elements.map((element) => element.name)).toEqual(['Büro'])
    expect(truncated).toBe(false)
    const { sql, params } = new PgDialect().sqlToQuery(read.where[0] as SQL)
    expect(sql).toContain('"bim_elements"."ifc_type" = ')
    expect(params).toContain('IfcSpace')
  })
})

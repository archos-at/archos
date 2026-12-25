import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { officeDay } from '@/lib/format'
import { getDb } from '@/lib/db'
import { sqlTextArray } from '@/lib/db/sql-list'
import { withTenant } from '@/lib/db/tenant-context'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ListedWork, WorksQuery } from '@/lib/base-knowledge/wire/time'
import { recordReadable } from '../store/visibility'
import { readTerritoryChain } from './repository'

const MAX_WORK_IDS = 5000

interface ListedWorkRow extends Record<string, unknown> {
  id: string
  designation: string | null
  title: string
  kind: string | null
  territory_ids: string[] | null
}

export interface WorkList {
  works: ListedWork[]
  nextCursor: string | null
}

function matching(q: string | undefined): SQL {
  const words = (q ?? '').split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return sql`TRUE`
  const each = words.map((word) => {
    const like = `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
    return sql`(r.id ILIKE ${like} OR w.title ILIKE ${like} OR (w.identifiers ->> 'designation') ILIKE ${like})`
  })
  return sql.join(each, sql` AND `)
}

function holdingIn(chain: readonly string[] | null): SQL {
  if (chain === null) return sql`TRUE`
  return sql`(w.territory_ids && ${sqlTextArray(chain)}
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(w.addressees) AS a WHERE a ->> 'territoryId' = ANY(${sqlTextArray(chain)})))`
}

export async function listWorks(session: AuthorizedSession, query: WorksQuery, now: Date = new Date()): Promise<WorkList> {
  const organizationId = session.organizationId
  const chain = query.territoryId
    ? await readTerritoryChain(organizationId, query.territoryId, officeDay(now))
    : null
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<ListedWorkRow>(sql`
      SELECT r.id, w.identifiers ->> 'designation' AS designation, w.title, w.kind, w.territory_ids
      FROM knowledge_records r JOIN knowledge_work_revisions w ON w.revision_id = r.head_revision_id
      WHERE r.type = 'work' AND ${recordReadable('r', organizationId)}
        AND ${holdingIn(chain)} AND ${matching(query.q)}
        AND ${query.cursor === undefined ? sql`TRUE` : sql`r.id > ${query.cursor}`}
      ORDER BY r.id
      LIMIT ${query.limit + 1}`)
  )
  const page = rows.slice(0, query.limit)
  return {
    works: page.map((row) => ({
      id: String(row.id),
      designation: row.designation === null ? null : String(row.designation),
      title: String(row.title),
      kind: row.kind === null ? null : String(row.kind),
      territoryIds: (row.territory_ids ?? []).map(String),
    })),
    nextCursor: rows.length > query.limit ? String(page.at(-1)?.id) : null,
  }
}

export async function readableWorkIds(organizationId: string): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<{ id: string }>(sql`
      SELECT r.id FROM knowledge_records r
      WHERE r.type = 'work' AND ${recordReadable('r', organizationId)}
      ORDER BY r.id
      LIMIT ${MAX_WORK_IDS}`)
  )
  return rows.map((row) => String(row.id))
}

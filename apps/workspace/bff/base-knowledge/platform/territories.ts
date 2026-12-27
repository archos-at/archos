import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import type { getDb } from '@/lib/db'
import { walkSeeds, type TerritoryParent } from '../chain/territory-chain'
import { sqlTextArray } from '@/lib/db/sql-list'
import { recordReadable } from '../store/visibility'

interface TerritoryRow extends Record<string, unknown> {
  id: string
  parents: TerritoryParent[]
}

const MAX_TERRITORY_DEPTH = 16

export const withTerritoryChain = (organizationId: string, leafId: string): SQL => sql`
    WITH RECURSIVE chain(id, depth) AS (
      SELECT unnest(${sqlTextArray(walkSeeds(leafId))}), 0
      UNION
      SELECT p.id, c.depth + 1
      FROM chain c
      JOIN knowledge_records r ON r.id = c.id AND r.organization_id IS NULL AND r.type = 'territory'
      JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
      CROSS JOIN LATERAL (SELECT d ->> 'id' AS id FROM jsonb_array_elements(t.parents) AS d) p
      WHERE c.depth < ${MAX_TERRITORY_DEPTH} AND ${recordReadable('r', organizationId)}
    )`

export async function readTerritoryParents(
  db: ReturnType<typeof getDb>,
  organizationId: string,
  territoryId: string
): Promise<Map<string, TerritoryParent[]>> {
  const rows = await db.execute<TerritoryRow>(sql`${withTerritoryChain(organizationId, territoryId)}
    SELECT r.id, t.parents
    FROM knowledge_records r JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
    WHERE r.organization_id IS NULL AND r.id IN (SELECT id FROM chain) AND ${recordReadable('r', organizationId)}`)
  return new Map(rows.map((row) => [row.id, row.parents]))
}

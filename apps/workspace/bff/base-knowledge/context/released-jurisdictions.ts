import 'server-only'
import { sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { recordReadable } from '../store/visibility'
import type { ReleasedJurisdiction } from './jurisdiction'

const JURISDICTION_KINDS = ['country', 'state'] as const

const MAX_JURISDICTIONS = 500

interface JurisdictionRow extends Record<string, unknown> {
  id: string
  name: string
  aliases: Record<string, string> | null
}

export async function releasedJurisdictions(organizationId: string): Promise<ReleasedJurisdiction[]> {
  const rows = await withTenant({ organizationId }, () => getDb().execute<JurisdictionRow>(sql`
    SELECT r.id, t.name, t.aliases
    FROM knowledge_records r JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
    WHERE r.type = 'territory' AND r.organization_id IS NULL
      AND t.kind IN (${sql.join(JURISDICTION_KINDS.map((kind) => sql`${kind}`), sql`, `)})
      AND (t.valid_to IS NULL OR t.valid_to > current_date)
      AND ${recordReadable('r', organizationId)}
    ORDER BY r.id
    LIMIT ${MAX_JURISDICTIONS}`))
  return rows.map((row) => ({ territoryId: row.id, name: row.name, aliases: Object.values(row.aliases ?? {}) }))
}

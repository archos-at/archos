import 'server-only'
import { sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { sqlTextArray } from '@/lib/db/sql-list'
import { withTenant } from '@/lib/db/tenant-context'
import { recordReadable } from '../store/visibility'
import { countryOf } from '../context/resolve'
import type { EditionBinding, EditionBindings } from './edition-bindings'
import { MAX_ROWS } from './load'

interface BindingRow extends Record<string, unknown> {
  edition_id: string
  valid_from: string | null
  valid_to: string | null
  territory_ids: string[] | null
}

interface EditionRow extends Record<string, unknown> {
  id: string
  label: string
  corpus_files: string[] | null
}

interface TerritoryNameRow extends Record<string, unknown> {
  id: string
  name: string
}

const dateText = (value: unknown): string | null => (value === null || value === undefined ? null : String(value).slice(0, 10))

async function bindingRows(organizationId: string): Promise<BindingRow[]> {
  return getDb().execute<BindingRow>(sql`
    SELECT x.to_id AS edition_id, x.valid_from, x.valid_to, w.territory_ids
    FROM knowledge_records r JOIN knowledge_relation_revisions x ON x.revision_id = r.head_revision_id
    LEFT JOIN LATERAL (
      SELECT wv.territory_ids
      FROM knowledge_records wr JOIN knowledge_work_revisions wv ON wv.revision_id = wr.head_revision_id
      WHERE wr.type = 'work' AND wr.id = CASE WHEN x.from_type = 'work' THEN x.from_id ELSE (
        SELECT fe.work_id FROM knowledge_records fr JOIN knowledge_edition_revisions fe ON fe.revision_id = fr.head_revision_id
        WHERE fr.id = x.from_id) END
      LIMIT 1
    ) w ON true
    WHERE r.type = 'relation' AND ${recordReadable('r', organizationId)}
      AND x.relation_type = 'makes_binding' AND x.to_type = 'edition'
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function siblingEditions(organizationId: string, bound: readonly string[]): Promise<EditionRow[]> {
  return getDb().execute<EditionRow>(sql`
    SELECT r.id, e.label,
      (SELECT array_agg(m.corpus_file ORDER BY m.corpus_file)
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id AND m.corpus_file IS NOT NULL) AS corpus_files
    FROM knowledge_records r JOIN knowledge_edition_revisions e ON e.revision_id = r.head_revision_id
    WHERE r.type = 'edition' AND ${recordReadable('r', organizationId)}
      AND e.work_id IN (
        SELECT be.work_id FROM knowledge_records br JOIN knowledge_edition_revisions be ON be.revision_id = br.head_revision_id
        WHERE br.id = ANY(${sqlTextArray(bound)}))
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function territoryNames(organizationId: string, ids: readonly string[]): Promise<TerritoryNameRow[]> {
  return getDb().execute<TerritoryNameRow>(sql`
    SELECT r.id, t.name
    FROM knowledge_records r JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
    WHERE r.type = 'territory' AND r.organization_id IS NULL AND r.id = ANY(${sqlTextArray(ids)})
      AND ${recordReadable('r', organizationId)}
    LIMIT ${MAX_ROWS}`)
}

export async function loadEditionBindings(organizationId: string, countries: readonly string[]): Promise<EditionBindings> {
  const wanted = new Set(countries)
  return withTenant({ organizationId }, async () => {
    const bindings: EditionBinding[] = (await bindingRows(organizationId)).flatMap((row) => {
      const territoryIds = (row.territory_ids ?? []).filter((id) => wanted.has(countryOf(id) ?? ''))
      return territoryIds.length > 0
        ? [{ editionId: row.edition_id, territoryIds, validFrom: dateText(row.valid_from), validTo: dateText(row.valid_to) }]
        : []
    })
    if (bindings.length === 0) return { editions: [], bindings: [], territoryNames: new Map() }
    const bound = [...new Set(bindings.map((binding) => binding.editionId))]
    const [editions, names] = await Promise.all([
      siblingEditions(organizationId, bound),
      territoryNames(organizationId, [...new Set(bindings.flatMap((binding) => binding.territoryIds))]),
    ])
    return {
      editions: editions.map((row) => ({ id: row.id, label: row.label, corpusFiles: row.corpus_files ?? [] })),
      bindings,
      territoryNames: new Map(names.map((row) => [row.id, row.name])),
    }
  })
}

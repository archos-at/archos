import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentSearchFacets } from '@/lib/db/schema/document-search'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { documentSearchWhere, pgTextArray } from './document-repository'
import type { SearchReach } from './reach'
import type { DocumentFilters } from './search-wire'

const f = documentSearchFacets

export async function countDocumentsStillReading(reach: SearchReach, includeArchived: boolean): Promise<number> {
  const [row] = await withTenant({ organizationId: reach.organizationId }, () =>
    getDb()
      .select({ reading: sql<number>`count(*)` })
      .from(documents)
      .leftJoin(f, eq(f.documentId, documents.id))
      .where(documentSearchWhere(reach, { filters: { states: ['reading'], includeArchived }, text: null, citedBy: null, citing: null }))
  )
  return Number(row?.reading ?? 0)
}

const NAME_WORDS_MAX = 20_000

export async function listDocumentNameWords(reach: SearchReach, filters: DocumentFilters, initials: readonly string[]): Promise<string[]> {
  if (initials.length === 0) return []
  const where = documentSearchWhere(reach, { filters, text: null, citedBy: null, citing: null })
  const rows = await withTenant({ organizationId: reach.organizationId }, () => {
    const names = getDb()
      .select({ word: sql<string>`string_to_table(translate(concat_ws(' ', ${documents.filename}, ${documents.displayName}, ${f.title}), '_.,;:()/-', '         '), ' ')`.as('word') })
      .from(documents)
      .leftJoin(f, eq(f.documentId, documents.id))
      .where(where)
      .as('names')
    return getDb()
      .selectDistinct({ word: names.word })
      .from(names)
      .where(sql`lower(left(${names.word}, 1)) = ANY(${pgTextArray(initials)})`)
      .limit(NAME_WORDS_MAX)
  })
  return rows.map((row) => String(row.word))
}

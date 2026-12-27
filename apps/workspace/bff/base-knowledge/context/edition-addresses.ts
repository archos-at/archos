import 'server-only'
import { sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { sqlTextArray } from '@/lib/db/sql-list'
import { withTenant } from '@/lib/db/tenant-context'
import { recordReadable } from '../store/visibility'

export interface EditionAddress {
  readonly corpusFile: string | null
  readonly url: string
}

/** Where the editions the office may read are published, for files of the base corpus and for addresses that may be one. */
export async function editionAddresses(organizationId: string, { files, urls }: { files: readonly string[]; urls: readonly string[] }): Promise<EditionAddress[]> {
  if (files.length === 0 && urls.length === 0) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<{ corpus_file: string | null; url: string }>(sql`
      SELECT found.corpus_file, found.url
      FROM (
        SELECT mr.id, m.edition_id, m.corpus_file, kr.provenance -> 'citations' -> 0 ->> 'url' AS url
        FROM knowledge_records mr
        JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
        JOIN knowledge_revisions kr ON kr.revision_id = mr.head_revision_id
        WHERE mr.organization_id IS NULL
      ) found
      JOIN knowledge_records r ON r.id = found.edition_id AND r.type = 'edition'
      WHERE found.url IS NOT NULL AND ${recordReadable('r', organizationId)}
        AND (found.corpus_file = ANY(${sqlTextArray(files)}) OR found.url = ANY(${sqlTextArray(urls)}))
      ORDER BY found.id`),
  )
  return rows.map(({ corpus_file, url }) => ({ corpusFile: corpus_file, url }))
}

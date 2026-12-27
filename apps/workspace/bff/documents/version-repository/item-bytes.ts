import { sql, type AnyColumn, type SQL } from 'drizzle-orm'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'

interface ItemScreeningColumns {
  authoredBy: AnyColumn
  screenedHash: AnyColumn
}

export function clearedItemBytes(
  version: Pick<DocumentVersion, 'contentHash' | 'screenedHash'>,
  item: ItemScreeningColumns,
): { screenedHash?: SQL } {
  if (version.contentHash === null || version.screenedHash !== version.contentHash) return {}
  return { screenedHash: sql`CASE WHEN ${item.authoredBy} <> 'user' THEN ${version.contentHash} ELSE ${item.screenedHash} END` }
}

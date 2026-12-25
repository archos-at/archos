import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import type { DocumentReader } from '@/lib/documents/visibility'
import { listDocumentSheets } from './repository'

/** Which of these documents the reading classed as a drawing on their first page. */
export async function documentsDrawnOnPageOne(organizationId: string, documentIds: readonly string[], reader: DocumentReader): Promise<Set<string>> {
  if (documentIds.length === 0) return new Set()
  const rows = await withTenant({ organizationId }, () => listDocumentSheets(organizationId, documentIds, reader))
  return new Set(rows.filter((sheet) => sheet.page === 1 && sheet.kind === 'drawing').map((sheet) => sheet.documentId))
}

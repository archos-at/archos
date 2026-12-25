import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import { SCREENED_ONLY } from '@/lib/documents/visibility'
import { listDocumentSheets } from './repository'

/** Which of these documents the reading classed as a drawing on their first page: a hint, so a failed read is none and never costs the answer it goes into. */
export async function documentsDrawnOnPageOne(organizationId: string, documentIds: readonly string[]): Promise<Set<string>> {
  if (documentIds.length === 0) return new Set()
  const rows = await withTenant({ organizationId }, () => listDocumentSheets(organizationId, documentIds, SCREENED_ONLY)).catch((error: unknown) => {
    console.warn('[sheets] which documents are drawings could not be read:', error)
    return []
  })
  return new Set(rows.filter((sheet) => sheet.page === 1 && sheet.kind === 'drawing').map((sheet) => sheet.documentId))
}

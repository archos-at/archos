import 'server-only'
import { declareDocuments } from '@/lib/files/declaration'
import { listDocumentIdsUnderPaths } from './folder-subtree-repository'
import type { DocumentShelf } from './shelf'

export const DECLARED_AT_ONCE = 500

export async function declareAll(organizationId: string, documentIds: readonly string[]): Promise<void> {
  for (let from = 0; from < documentIds.length; from += DECLARED_AT_ONCE) {
    await declareDocuments(organizationId, documentIds.slice(from, from + DECLARED_AT_ONCE))
  }
}

export async function declareOrLeaveToReconcile(
  organizationId: string,
  documentIds: readonly string[],
  what: string,
): Promise<boolean> {
  try {
    await declareAll(organizationId, documentIds)
    return true
  } catch (error) {
    console.error(
      `[documents] ${what}: the file service was not told about ${documentIds.length} documents, the nightly reconcile declares them again:`,
      String(error).slice(0, 200),
    )
    return false
  }
}

export async function declareUnderFolders(
  shelf: DocumentShelf,
  organizationId: string,
  paths: readonly string[],
  what: string,
): Promise<boolean> {
  try {
    let afterId: string | null = null
    for (;;) {
      const ids = await listDocumentIdsUnderPaths(shelf, organizationId, paths, afterId, DECLARED_AT_ONCE)
      if (ids.length > 0) await declareDocuments(organizationId, ids)
      if (ids.length < DECLARED_AT_ONCE) return true
      afterId = ids[ids.length - 1]
    }
  } catch (error) {
    console.error(
      `[documents] ${what}: the file service was not told about the documents under ${paths.length} folders, the nightly reconcile declares them again:`,
      String(error).slice(0, 200),
    )
    return false
  }
}

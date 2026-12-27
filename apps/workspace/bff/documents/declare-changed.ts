import 'server-only'
import { declareDocuments, type Declaring } from '@/lib/files/declaration'
import { listDocumentIdsUnderPaths, listOrganizationDocumentIds, listShelfDocumentIds } from './declare-repository'
import type { DocumentShelf } from './shelf'

export const DECLARED_AT_ONCE = 500

export async function declareAll(organizationId: string, documentIds: readonly string[], declaring: Declaring = {}): Promise<void> {
  for (let from = 0; from < documentIds.length; from += DECLARED_AT_ONCE) {
    await declareDocuments(organizationId, documentIds.slice(from, from + DECLARED_AT_ONCE), declaring)
  }
}

export async function declareOrLeaveToReconcile(
  organizationId: string,
  documentIds: readonly string[],
  what: string,
  declaring: Declaring = {},
): Promise<boolean> {
  try {
    await declareAll(organizationId, documentIds, declaring)
    return true
  } catch (error) {
    console.error(
      `[documents] ${what}: the file service was not told about ${documentIds.length} documents, the scheduled reconcile declares them again:`,
      String(error).slice(0, 200),
    )
    return false
  }
}

async function declareEveryPage(
  nextPage: (afterId: string | null) => Promise<string[]>,
  organizationId: string,
): Promise<number> {
  let declared = 0
  let afterId: string | null = null
  for (;;) {
    const ids = await nextPage(afterId)
    if (ids.length > 0) await declareDocuments(organizationId, ids)
    declared += ids.length
    if (ids.length < DECLARED_AT_ONCE) return declared
    afterId = ids[ids.length - 1]
  }
}

export async function declareUnderFolders(
  shelf: DocumentShelf,
  organizationId: string,
  paths: readonly string[],
  what: string,
): Promise<boolean> {
  try {
    await declareEveryPage((afterId) => listDocumentIdsUnderPaths(shelf, organizationId, paths, afterId, DECLARED_AT_ONCE), organizationId)
    return true
  } catch (error) {
    console.error(
      `[documents] ${what}: the file service was not told about the documents under ${paths.length} folders, the scheduled reconcile declares them again:`,
      String(error).slice(0, 200),
    )
    return false
  }
}

export async function declareShelf(shelf: DocumentShelf, organizationId: string, what: string): Promise<boolean> {
  try {
    await declareEveryPage((afterId) => listShelfDocumentIds(shelf, organizationId, afterId, DECLARED_AT_ONCE), organizationId)
    return true
  } catch (error) {
    console.error(
      `[documents] ${what}: the file service was not told about the documents of a shelf, the scheduled reconcile declares them again:`,
      String(error).slice(0, 200),
    )
    return false
  }
}

export function declareOrganization(organizationId: string): Promise<number> {
  return declareEveryPage((afterId) => listOrganizationDocumentIds(organizationId, afterId, DECLARED_AT_ONCE), organizationId)
}

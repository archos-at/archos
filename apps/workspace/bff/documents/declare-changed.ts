import 'server-only'
import { declareDocuments } from '@/lib/files/declaration'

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

import 'server-only'
import type { AskFocus } from '@/lib/agent-asks/ask-wire'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveProjectDocumentsByName } from '@/lib/documents/document-listing'
import type { GoldenCaseContext } from '../wire/golden-case'

export async function goldenFocus(
  operator: AuthorizedSession,
  projectId: string | null,
  focus: GoldenCaseContext['focus']
): Promise<AskFocus | undefined> {
  if (!focus) return undefined
  if (!projectId) throw new Error(`the case frames "${focus.fileName}" but names no project to find it in`)
  const found = await resolveProjectDocumentsByName(operator, projectId, [focus.fileName])
  if (found.length !== 1 || !found[0]) {
    throw new Error(
      found.length === 0
        ? `no document named "${focus.fileName}" in the case's project; upload it there`
        : `${found.length} documents are named "${focus.fileName}" in the case's project; keep one`
    )
  }
  return { documentId: found[0].id, ...(focus.region && { region: focus.region }) }
}

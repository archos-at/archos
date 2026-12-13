import 'server-only'
import type { AskFocus } from '@/lib/agent-asks/ask-wire'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveProjectDocumentsByName } from '@/lib/documents/document-listing'
import type { GoldenFocus } from '../wire/golden-case'

export async function goldenFocus(
  operator: AuthorizedSession,
  projectId: string | null,
  focus: GoldenFocus | undefined
): Promise<AskFocus | undefined> {
  if (!focus) return undefined
  if (!projectId) throw new Error(`the case frames "${focus.file}" but names no project to find it in`)
  const found = await resolveProjectDocumentsByName(operator, projectId, [focus.file])
  if (found.length !== 1 || !found[0]) {
    throw new Error(
      found.length === 0
        ? `no document named "${focus.file}" in the case's project; upload it there`
        : `${found.length} documents are named "${focus.file}" in the case's project; keep one`
    )
  }
  const [x = 0, y = 0, w = 0, h = 0] = focus.box
  const [right, bottom] = [Math.min(1, x + w), Math.min(1, y + h)]
  const points: [number, number][] = [
    [x, y],
    [right, y],
    [right, bottom],
    [x, bottom],
  ]
  return { documentId: found[0].id, region: { page: focus.page, points } }
}

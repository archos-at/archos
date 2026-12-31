import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds, requireFolderWrite } from '@/lib/authz/folder-access'
import { ApiError } from '@/lib/api/errors'
import { memberReader } from '@/lib/documents/document-reader'
import { nameConflictWith } from '@/lib/documents/name-conflict'
import { WITHOUT_REPLACE, type NameConflict } from '@/lib/documents/name-conflict-wire'
import { isReplaced } from '@/lib/documents/revision-candidates'
import { findRevisionSeriesRows, type RevisionSeriesRow } from '@/lib/documents/revision-candidates-repository'
import { projectShelf } from '@/lib/documents/shelf'
import { documentsKept } from './kept-repository'
import { folded } from './mount'
import { lastWordOf, samePlan } from './next-index'

export interface HeldPlan {
  row: RevisionSeriesRow
  /** Another document followed it already, so nothing more can follow it. */
  isReplaced: boolean
}

/** What may be an earlier state of this file, by its name alone: only a person can say so. What came from the server itself is followed there. */
export async function planInProject(session: AuthorizedSession, projectId: string, name: string, into: string | null | undefined): Promise<HeldPlan | null> {
  const word = lastWordOf(name)
  if (!word) return null
  const { organizationId, userId } = session
  const rows = await findRevisionSeriesRows(projectShelf(projectId), organizationId, [word], { hiddenFolderIds: await getHiddenFolderIds(session, projectId), reader: memberReader(userId) })
  const alike = rows.flatMap((row) => {
    const same = samePlan(name, row.filename)
    const takesItsName = folded(row.filename) === folded(name) && row.folderId === into
    return same && same.other <= same.own && !takesItsName ? [{ row, ...same }] : []
  })
  if (alike.length === 0) return null
  const fromServer = await documentsKept(organizationId, projectId, alike.map(({ row }) => row.id))
  const copiedUpTo = Math.max(-1, ...alike.flatMap(({ row, other, isSameSheet }) => (isSameSheet && fromServer.has(row.id) ? [other] : [])))
  for (const { row, own, other } of alike.filter(({ row, other }) => !fromServer.has(row.id) && other > copiedUpTo).toSorted((one, two) => two.other - one.other)) {
    const replaced = await isReplaced(row)
    if (!replaced || own === other) return { row, isReplaced: replaced }
  }
  return null
}

const mayWriteIn = (session: AuthorizedSession, projectId: string, folderId: string | null): Promise<boolean> =>
  requireFolderWrite(session, projectId, [folderId]).then(
    () => true,
    (error: unknown) => {
      if (error instanceof ApiError) return false
      throw error
    }
  )

export async function planConflict(session: AuthorizedSession, projectId: string, { row, isReplaced: replaced }: HeldPlan, name: string): Promise<NameConflict> {
  const canFollow = !replaced && (await mayWriteIn(session, projectId, row.folderId))
  return { ...nameConflictWith(row, name, row.folderId, name, canFollow ? undefined : WITHOUT_REPLACE), samePlan: true }
}

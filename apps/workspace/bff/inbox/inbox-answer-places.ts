import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isAgentWakesEnabled } from '@/lib/authz/feature-flags'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { InboxItem } from '@/lib/db/schema/inbox'
import { canWriteDocument } from '@/lib/documents/can-write'
import { targetKey } from './inbox-target-access'
import type { InboxTargetAccess } from './targets'
import { canonicalInboxType, isMarkAnchored, type InboxAnswerPlace } from './types'

const asksOnAnchor = (row: InboxItem): boolean => row.actionable && row.anchorId !== null && !row.inertAt

const asksAboutMark = (row: InboxItem): boolean => asksOnAnchor(row) && row.resourceType === 'document' && isMarkAnchored(row.type)

const asksAboutIssue = (row: InboxItem): boolean =>
  asksOnAnchor(row) && row.resourceType === 'project' && canonicalInboxType(row.type) === 'annotation.assigned_to_you'

const mayChangeIssues = (session: AuthorizedSession, projectId: string): Promise<boolean> =>
  requireProjectAccess(session, projectId, DOCUMENT_WRITE_PERMISSIONS).then(() => true)

export interface MarkAnswers {
  /** The documents and projects of these rows the reader may write in. */
  writable: ReadonlySet<string>
  wakesOn: boolean
}

export async function markAnswersFor(
  session: AuthorizedSession,
  rows: readonly InboxItem[],
  targets: Map<string, InboxTargetAccess | null>,
): Promise<MarkAnswers> {
  const idsOf = (asks: (row: InboxItem) => boolean): string[] => [
    ...new Set(rows.filter((row) => asks(row) && targets.get(targetKey(row.resourceType, row.resourceId))).map((row) => row.resourceId)),
  ]
  const verdictsOf = (ids: readonly string[], mayWrite: (session: AuthorizedSession, id: string) => Promise<boolean>) =>
    Promise.all(ids.map(async (id) => [id, await mayWrite(session, id).catch(() => false)] as const))
  const verdicts = (await Promise.all([verdictsOf(idsOf(asksAboutMark), canWriteDocument), verdictsOf(idsOf(asksAboutIssue), mayChangeIssues)])).flat()
  return {
    writable: new Set(verdicts.filter(([, writable]) => writable).map(([id]) => id)),
    wakesOn: isAgentWakesEnabled(session),
  }
}

export function answerPlaceOf(row: InboxItem, reachable: boolean, answers: MarkAnswers): InboxAnswerPlace | null {
  if (!reachable || !(asksAboutMark(row) || asksAboutIssue(row)) || !answers.writable.has(row.resourceId)) return null
  return canonicalInboxType(row.type) === 'agent.asks_you' && !answers.wakesOn ? 'review' : 'row'
}

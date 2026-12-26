import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveNamedFolder } from '@/lib/documents/agent-folder'
import { resolvePeople } from '@/lib/sharing/directory'
import type { TaskBrief, TaskBriefView } from './brief'

export type ApproverNames = ReadonlyMap<string, string | null>

interface Briefed {
  requesterUserId: string
  plan: { brief?: TaskBrief | null }
}

export const approverOf = (row: Briefed): string => row.plan.brief?.approverUserId ?? row.requesterUserId

export async function approverNames(organizationId: string, rows: readonly Briefed[]): Promise<ApproverNames> {
  const ids = [...new Set(rows.filter((row) => row.plan.brief).map(approverOf))]
  if (ids.length === 0) return new Map()
  const people = await resolvePeople(organizationId, ids)
  return new Map(ids.map((id) => [id, people.get(id)?.name ?? null]))
}

export function briefViewOf(row: Briefed, names: ApproverNames): TaskBriefView | null {
  const { brief } = row.plan
  if (!brief) return null
  const approverUserId = approverOf(row)
  return { ...brief, approverUserId, approverName: names.get(approverUserId) ?? null }
}

export async function checkedBrief(
  session: AuthorizedSession,
  projectId: string,
  brief: TaskBrief | null | undefined,
): Promise<TaskBrief | null> {
  if (!brief) return null
  if (brief.folder) await resolveNamedFolder(session, projectId, brief.folder)
  if (brief.approverUserId && brief.approverUserId !== session.userId) {
    const people = await resolvePeople(session.organizationId, [brief.approverUserId])
    if (!people.get(brief.approverUserId)) {
      throw new UnprocessableError('The approver is not a member of this office', { reason: 'approver-unknown' })
    }
  }
  return brief
}


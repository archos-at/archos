import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'
import { listProjectNamesInOrg } from './repository'
import { PROJECT_MEMBER_ROLES, type ProjectMemberRoleSlug } from './participants-client'

export interface RoleNews {
  type: 'project.member_added' | 'project.role_changed'
  role: ProjectMemberRoleSlug
}

const strongest = (roles: readonly string[]): ProjectMemberRoleSlug | null => PROJECT_MEMBER_ROLES.findLast((role) => roles.includes(role)) ?? null

/** What a person learns when their roles in a project went from `before` to `after`; null when they can do what they could. */
export function roleNewsOf(before: readonly string[], after: readonly string[]): RoleNews | null {
  const role = strongest(after)
  if (!role || role === strongest(before)) return null
  return { type: before.length === 0 ? 'project.member_added' : 'project.role_changed', role }
}

export async function tellRoleNews(session: AuthorizedSession, projectId: string, recipientUserId: string, { type, role }: RoleNews): Promise<void> {
  const { organizationId, userId: actorUserId } = session
  await bestEffortInbox(`${type} for project ${projectId}`, organizationId, async () => {
    const subject = (await listProjectNamesInOrg(organizationId, [projectId])).get(projectId) ?? null
    await emitInboxItems([
      {
        organizationId,
        recipientUserId,
        type,
        resourceType: 'project',
        resourceId: projectId,
        actorUserId,
        groupKey: inboxGroupKey(type, 'project', projectId),
        payload: { subject, variant: role.replace('project-', '') },
      },
    ])
  })
}

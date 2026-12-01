import 'server-only'
import { ConflictError, ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { authorize, can } from '@/lib/authz/decide'
import { canManageSkills } from '@/lib/authz/organizations'
import type { Skill, SkillScope } from '@/lib/db/schema/jobs'
import type { SkillHolder, SkillReach } from './repository'
import type { CreateSkillInput } from './types'

export type SkillHolderScope = SkillScope | 'platform'

export const SCOPE_RANK: Record<SkillHolderScope, number> = { platform: 0, organization: 1, user: 2, project: 3 }

export function narrower(left: SkillHolderScope, right: SkillHolderScope): boolean {
  return SCOPE_RANK[left] > SCOPE_RANK[right]
}

export function holderOf(skill: Pick<Skill, 'scope' | 'projectId' | 'ownerUserId'>): SkillHolder {
  if (skill.scope === 'project' && skill.projectId) return { scope: 'project', projectId: skill.projectId }
  if (skill.scope === 'user' && skill.ownerUserId) return { scope: 'user', userId: skill.ownerUserId }
  return { scope: 'organization' }
}

export async function reachFor(session: AuthorizedSession, projectId?: string | null): Promise<SkillReach> {
  if (projectId) await authorize(session, 'project:view', { type: 'project', id: projectId })
  return { userId: session.userId, projectId: projectId ?? null }
}

export async function mayWrite(session: AuthorizedSession, holder: SkillHolder): Promise<boolean> {
  switch (holder.scope) {
    case 'organization':
      return canManageSkills(session)
    case 'user':
      return holder.userId === session.userId
    case 'project':
      return can(session, 'project:skills:manage', { type: 'project', id: holder.projectId })
  }
}

export async function assertMayWrite(session: AuthorizedSession, holder: SkillHolder): Promise<void> {
  if (holder.scope === 'project') {
    await authorize(session, 'project:view', { type: 'project', id: holder.projectId })
  }
  if (await mayWrite(session, holder)) return
  throw new ForbiddenError(
    holder.scope === 'project'
      ? 'You need project:skills:manage on this project to change its skills.'
      : holder.scope === 'user'
        ? 'A personal skill is changed by its owner only.'
        : 'You need org skills management rights.',
  )
}

export function holderOfInput(session: AuthorizedSession, input: CreateSkillInput): SkillHolder {
  switch (input.scope) {
    case 'project':
      if (!input.projectId) throw new ConflictError('A project skill needs its projectId.')
      return { scope: 'project', projectId: input.projectId }
    case 'user':
      return { scope: 'user', userId: session.userId }
    default:
      return { scope: 'organization' }
  }
}

export function holderLabel(holder: SkillHolder): string {
  return holder.scope === 'project' ? 'this project' : holder.scope === 'user' ? 'your own skills' : 'this organization'
}

export function narrowestRow(rows: Skill[]): Skill | undefined {
  const narrowestFirst = [...rows].sort((left, right) => SCOPE_RANK[right.scope] - SCOPE_RANK[left.scope])
  return narrowestFirst.find((row) => row.enabled) ?? narrowestFirst[0]
}

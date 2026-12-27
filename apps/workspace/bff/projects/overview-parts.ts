import 'server-only'
import { isAuthzRefusal } from '@/lib/api/errors'
import { pageOfList } from '@/lib/api/offset-page'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listProjectMembers, type ProjectMember } from './members-service'
import { OVERVIEW_MEMBERS_SHOWN, type ProjectOverviewPart } from './overview-wire'
import { getProjectOverview } from './service'

const MEMBERS_WITHHELD =
  'The members are left out: only a person who manages the members of this project sees who holds a role on it.'

interface OverviewMembers {
  people: Pick<ProjectMember, 'userId' | 'name' | 'role'>[]
  total: number
  nextCursor: string | null
}

type ProjectOverviewWithParts = Awaited<ReturnType<typeof getProjectOverview>> & { members?: OverviewMembers; membersWithheld?: string }

async function membersPart(
  session: AuthorizedSession,
  projectId: string
): Promise<Pick<ProjectOverviewWithParts, 'members' | 'membersWithheld'>> {
  try {
    const { members } = await listProjectMembers(session, projectId)
    const { rows, nextCursor } = pageOfList(members, { limit: OVERVIEW_MEMBERS_SHOWN, offset: 0 })
    const people = rows.map(({ userId, name, role }) => ({ userId, name, role }))
    return { members: { people, total: members.length, nextCursor } }
  } catch (error) {
    if (isAuthzRefusal(error)) return { membersWithheld: MEMBERS_WITHHELD }
    throw error
  }
}

export async function getProjectOverviewWithParts(
  session: AuthorizedSession,
  projectId: string,
  include: readonly ProjectOverviewPart[] = []
): Promise<ProjectOverviewWithParts> {
  const overview = await getProjectOverview(session, projectId)
  return include.includes('members') ? { ...overview, ...(await membersPart(session, projectId)) } : overview
}

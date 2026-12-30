import 'server-only'
import { activeMembersHolding } from '@/lib/organizations/members-holding'
import { resolvePeople } from '@/lib/sharing/directory'

const NAMED_COLLEAGUES = 3

/** The names of a few colleagues who hold `permission`; none when they cannot be read. */
export async function colleaguesToAsk(organizationId: string, permission: string): Promise<string[]> {
  try {
    const ids = await activeMembersHolding(organizationId, permission)
    return [...(await resolvePeople(organizationId, ids)).values()]
      .map((person) => person.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, NAMED_COLLEAGUES)
  } catch (error) {
    console.warn(`[organization] who holds ${permission} could not be read for ${organizationId}:`, error)
    return []
  }
}

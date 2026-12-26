import 'server-only'
import type { AuthorizedSession, UserSession } from '@/lib/auth/types'
import { isFeatureEnabled } from '@/lib/authz/feature-flags'
import { PERMISSION_CHECKS_AT_ONCE } from '@/lib/authz/project-membership'
import { permissionsOnProject } from '@/lib/authz/projects'
import { isProjectClosed } from '@/lib/projects/project-status'
import { listProjects } from '@/lib/projects/service'
import { inPool } from '@/lib/utils/in-pool'
import type { Feature } from './feature'
import { FEATURE_IDS, featureOf, lineageOf, type FeatureId } from './map'

/** What decides which features a person has: what the office has switched on, and what the person may do. */
export interface Holder {
  readonly featureFlags: UserSession['featureFlags']
  readonly may: ReadonlySet<string>
}

export const mayUse = ({ may }: Holder, needs: Feature['needs']): boolean => !needs || needs.some((permission) => may.has(permission))

function holds(holder: Holder, id: FeatureId): boolean {
  return lineageOf(id).every((each) => {
    const { flags = [], needs, retired } = featureOf(each)
    return !retired && mayUse(holder, needs) && flags.every((flag) => isFeatureEnabled(holder, flag))
  })
}

export const featuresHeldBy = (holder: Holder): FeatureId[] => FEATURE_IDS.filter((id) => holds(holder, id))

const holding = ({ featureFlags, permissions }: AuthorizedSession, onProjects: Iterable<string>): Holder => ({
  featureFlags,
  may: new Set([...permissions, ...onProjects]),
})

export async function holderInProject(session: AuthorizedSession, projectId: string): Promise<Holder> {
  return holding(session, await permissionsOnProject(session, projectId))
}

/** A person who may do something in one of their projects reads about it wherever they are. */
export async function holderAnywhere(session: AuthorizedSession): Promise<Holder> {
  const open = (await listProjects(session)).filter((project) => !isProjectClosed(project))
  const each = await inPool(open, PERMISSION_CHECKS_AT_ONCE, ({ id }) => permissionsOnProject(session, id))
  return holding(session, each.flatMap((permissions) => [...permissions]))
}

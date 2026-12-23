import 'server-only'
import { sql } from 'drizzle-orm'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageMembers } from '@/lib/authz/organizations'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { listProjectsInOrg } from '@/lib/projects/repository'
import { projectsHolding } from '@/lib/projects/service'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { endDevice } from './device-ending'
import { liveSince } from './device-repository'
import { versionStanding } from './installers'
import type { OfficeComputers } from './office-wire'

interface OfficeDevice extends Record<string, unknown> {
  id: string
  user_id: string
  name: string | null
  platform: string | null
  model: string | null
  connected_at: string
  last_seen_at: string | null
  version: string | null
  project_ids: string[]
}

type Manager = Pick<AuthorizedSession, 'organizationId' | 'userId' | 'role' | 'permissions'>

/** The right to manage people is part of the question itself: without it the office has no computers to show. */
const officeDevices = (manager: Manager, deviceId?: string): Promise<OfficeDevice[]> =>
  withTenant({ organizationId: manager.organizationId, userId: manager.userId }, async () => [
    ...(await getDb().execute<OfficeDevice>(sql`
      SELECT id, user_id, name, platform, model, connected_at, last_seen_at, version, project_ids
      FROM cad_office_devices(${canManageMembers(manager)})
      ${deviceId === undefined ? sql`` : sql`WHERE id = ${deviceId}`}
      ORDER BY last_seen_at DESC NULLS LAST, id`)),
  ])

function requireManager(session: AuthorizedSession): void {
  if (!canManageMembers(session)) throw new ForbiddenError('Only whoever manages the people of the office sees all of its computers.')
}

export async function listOfficeComputers(session: AuthorizedSession, now = new Date()): Promise<OfficeComputers> {
  requireManager(session)
  const devices = await officeDevices(session)
  const [people, projects] = await Promise.all([
    loadOrganizationDirectory(session.organizationId),
    listProjectsInOrg(session.organizationId),
  ])
  const worked = projects.filter(({ id }) => devices.some((device) => device.project_ids.includes(id)))
  const open = new Map((await projectsHolding(session, worked)).map((project) => [project.id, project]))
  const computers = devices.map((device) => {
    const seen = device.project_ids.flatMap((id) => open.get(id) ?? [])
    const lastSeenAt = device.last_seen_at === null ? null : new Date(device.last_seen_at)
    return {
      id: device.id,
      person: { id: device.user_id, name: people.get(device.user_id)?.name ?? null },
      mine: device.user_id === session.userId,
      model: device.model,
      platform: device.platform,
      name: device.name,
      connectedAt: new Date(device.connected_at).toISOString(),
      lastSeenAt: lastSeenAt?.toISOString() ?? null,
      live: lastSeenAt !== null && lastSeenAt > liveSince(now),
      version: device.version,
      ...versionStanding(device.platform, device.version),
      projects: seen.map(({ id, name }) => ({ id, name })),
      hiddenProjects: worked.filter((project) => device.project_ids.includes(project.id)).length - seen.length,
    }
  })
  const connected = new Set(devices.map((device) => device.user_id))
  const notConnected = [...people.values()]
    .filter(({ userId }) => !connected.has(userId))
    .map(({ userId, name }) => ({ id: userId, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { computers, notConnected }
}

export async function endOfficeComputer(session: AuthorizedSession, deviceId: string, request?: Request): Promise<void> {
  requireManager(session)
  const [device] = await officeDevices(session, deviceId)
  if (!device) throw new NotFoundError('The office has no such computer connected.')
  await endDevice(
    { organizationId: session.organizationId, userId: device.user_id },
    device.id,
    { because: device.user_id === session.userId ? 'person' : 'office', actor: { userId: session.userId, email: session.email }, request }
  )
}

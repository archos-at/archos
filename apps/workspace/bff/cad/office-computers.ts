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
import { officeUpdates } from './office-updates'
import type { OfficeComputers, OfficeComputerUpdate } from './office-wire'
import { currentOffer, newerArrival, versionStanding } from './release-offer'
import { choiceFor, triesFirst, versionRun, type CadMachineUpdates } from './update-wire'

interface OfficeDevice extends Record<string, unknown> {
  id: string
  user_id: string
  name: string | null
  platform: string | null
  model: string | null
  connected_at: string
  last_seen_at: string | null
  version: string | null
  addon_version: string | null
  project_ids: string[]
  cad_versions: string[]
}

interface OfficeDeviceUpdate extends Record<string, unknown> {
  device_id: string
  updates_by: CadMachineUpdates | null
  version: string | null
  part: OfficeComputerUpdate['part'] | null
  outcome: OfficeComputerUpdate['outcome'] | null
  reason: string | null
  happened_at: string | null
}

type Manager = Pick<AuthorizedSession, 'organizationId' | 'userId' | 'role' | 'permissions'>

/** The right to manage people is part of the question itself: without it the office has no computers to show. */
const officeDevices = (manager: Manager, deviceId?: string): Promise<OfficeDevice[]> =>
  withTenant({ organizationId: manager.organizationId, userId: manager.userId }, async () => [
    ...(await getDb().execute<OfficeDevice>(sql`
      SELECT id, user_id, name, platform, model, connected_at, last_seen_at, version, addon_version, project_ids, cad_versions
      FROM cad_office_devices(${canManageMembers(manager)})
      ${deviceId === undefined ? sql`` : sql`WHERE id = ${deviceId}`}
      ORDER BY last_seen_at DESC NULLS LAST, id`)),
  ])

/** For each computer, what its IT set for updates and the newest update it told of; as above, nothing without the right to manage people. */
async function officeDeviceUpdates(manager: Manager): Promise<Map<string, OfficeDeviceUpdate>> {
  const rows = await withTenant({ organizationId: manager.organizationId, userId: manager.userId }, () =>
    getDb().execute<OfficeDeviceUpdate>(sql`
      SELECT device_id, updates_by, version, part, outcome, reason, happened_at
      FROM cad_office_device_updates(${canManageMembers(manager)})`)
  )
  return new Map([...rows].map((row) => [row.device_id, row]))
}

const updateOf = (row: OfficeDeviceUpdate | undefined): OfficeComputerUpdate | null =>
  row?.version && row.part && row.outcome && row.happened_at
    ? { version: row.version, part: row.part, outcome: row.outcome, reason: row.reason, at: new Date(row.happened_at).toISOString() }
    : null

function requireManager(session: AuthorizedSession): void {
  if (!canManageMembers(session)) throw new ForbiddenError('Only whoever manages the people of the office sees all of its computers.')
}

export async function listOfficeComputers(session: AuthorizedSession, now = new Date()): Promise<OfficeComputers> {
  requireManager(session)
  const devices = await officeDevices(session)
  const [people, projects, updates, offer, choice] = await Promise.all([
    loadOrganizationDirectory(session.organizationId),
    listProjectsInOrg(session.organizationId),
    officeDeviceUpdates(session),
    currentOffer(),
    officeUpdates(session.organizationId),
  ])
  const worked = projects.filter(({ id }) => devices.some((device) => device.project_ids.includes(id)))
  const open = new Map((await projectsHolding(session, worked)).map((project) => [project.id, project]))
  const computers = devices.map((device) => {
    const runs = device.version === null ? null : versionRun(device.version, device.addon_version)
    const seen = device.project_ids.flatMap((id) => open.get(id) ?? [])
    const lastSeenAt = device.last_seen_at === null ? null : new Date(device.last_seen_at)
    const standing = versionStanding(offer, device, runs)
    const updatesBy = updates.get(device.id)?.updates_by ?? null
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
      version: runs,
      cadVersions: device.cad_versions,
      ...standing,
      newerArrives: newerArrival(offer.release, choiceFor(choice, device.id), standing.newerVersion, updatesBy, now),
      triesFirst: triesFirst(choice, device.id),
      updatesBy,
      updatesItself: updatesBy === 'automatic' && offer.release !== null,
      update: updateOf(updates.get(device.id)),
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

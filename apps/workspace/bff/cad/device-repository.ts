import 'server-only'
import { and, desc, eq, gt, inArray, notInArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadDevices, cadInstances, cadModels, cadProjectLinks, type CadDevice, type CadInstance } from '@/lib/db/schema/cad'
import { projects, type Project } from '@/lib/db/schema/projects'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import type { MintedToken } from '@/lib/selector-token/token'
import { writeProblems } from './device-problems'
import type { CadOwner } from './live'
import { CAD_LIMITS, type CadInstanceReport, type CadSyncRequest } from './wire'

const devicesOf = (owner: CadOwner) => and(eq(cadDevices.organizationId, owner.organizationId), eq(cadDevices.userId, owner.userId))
const instancesOf = (owner: CadOwner) => and(eq(cadInstances.organizationId, owner.organizationId), eq(cadInstances.userId, owner.userId))
const linksOf = (owner: CadOwner) => and(eq(cadProjectLinks.organizationId, owner.organizationId), eq(cadProjectLinks.userId, owner.userId))

export const liveSince = (now: Date): Date => new Date(now.getTime() - CAD_LIMITS.liveSeconds * 1000)

/** The one read past the tenant: whose device a selector belongs to. Everything after runs as that person. */
export async function ownerOfSelector(selector: string): Promise<CadOwner | null> {
  const rows = await withPlatformAccess('cad connector entry: a machine has no session, so its credential names the person', () =>
    getDb().execute<{ organization_id: string; user_id: string }>(sql`SELECT organization_id, user_id FROM cad_device_owner(${selector})`)
  )
  return rows[0] ? { organizationId: rows[0].organization_id, userId: rows[0].user_id } : null
}

export async function findDeviceBySelector(owner: CadOwner, selector: string): Promise<CadDevice | null> {
  const [row] = await withTenant(owner, () =>
    getDb().select().from(cadDevices).where(and(devicesOf(owner), eq(cadDevices.credentialSelector, selector))).limit(1)
  )
  return row ?? null
}

/** One open code per person: a new one ends the one before it. */
export async function insertCode(owner: CadOwner, minted: MintedToken, codeExpiresAt: Date): Promise<void> {
  await withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      await tx.delete(cadDevices).where(and(devicesOf(owner), eq(cadDevices.credential, 'code')))
      await tx.insert(cadDevices).values({
        ...owner,
        credential: 'code',
        credentialSelector: minted.selector,
        credentialHash: minted.hash,
        codeExpiresAt,
      })
    })
  )
}

const OWNERS_PER_PAGE = 200

export const ownersOfDevices = (after: CadOwner | null): Promise<CadOwner[]> =>
  withPlatformAccess('cad device sweep: lists whose machines are connected; each is asked about and ended as that person', () =>
    getDb()
      .selectDistinct({ organizationId: cadDevices.organizationId, userId: cadDevices.userId })
      .from(cadDevices)
      .where(after ? sql`(${cadDevices.organizationId}, ${cadDevices.userId}) > (${after.organizationId}, ${after.userId})` : undefined)
      .orderBy(cadDevices.organizationId, cadDevices.userId)
      .limit(OWNERS_PER_PAGE)
  )

export const dropCodes = (owner: CadOwner): Promise<unknown> =>
  withTenant(owner, () => getDb().delete(cadDevices).where(and(devicesOf(owner), eq(cadDevices.credential, 'code'))))

export async function stillConnected(device: Pick<CadDevice, 'id' | 'organizationId' | 'userId'>): Promise<boolean> {
  const rows = await withTenant({ organizationId: device.organizationId, userId: device.userId }, () =>
    getDb().select({ id: cadDevices.id }).from(cadDevices).where(and(devicesOf(device), eq(cadDevices.id, device.id), eq(cadDevices.credential, 'token')))
  )
  return rows.length > 0
}

/** The code's row becomes the device. Only one of two callers holding the same code finds it still a code. */
export async function exchangeCode(
  owner: CadOwner,
  code: Pick<CadDevice, 'id' | 'credentialSelector'>,
  minted: MintedToken,
  machine: { name: string; platform: string; model: string | null; connectorVersion: string },
  now: Date
): Promise<CadDevice | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .update(cadDevices)
      .set({
        ...machine,
        credential: 'token',
        credentialSelector: minted.selector,
        credentialHash: minted.hash,
        codeExpiresAt: null,
        connectedAt: now,
        lastSeenAt: now,
      })
      .where(
        and(
          devicesOf(owner),
          eq(cadDevices.id, code.id),
          eq(cadDevices.credential, 'code'),
          eq(cadDevices.credentialSelector, code.credentialSelector),
          gt(cadDevices.codeExpiresAt, now)
        )
      )
      .returning()
  )
  return row ?? null
}

export async function listDevices(owner: CadOwner): Promise<CadDevice[]> {
  return withTenant(owner, () =>
    getDb()
      .select()
      .from(cadDevices)
      .where(and(devicesOf(owner), eq(cadDevices.credential, 'token')))
      .orderBy(desc(cadDevices.lastSeenAt), desc(cadDevices.id))
  )
}

export interface LiveModel {
  instance: CadInstance
  deviceName: string | null
  linkedProjectId: string | null
  linkedModelId: string | null
  shares: boolean | null
  linkedProjectName: string | null
  linkedProjectStatus: Project['status'] | null
}

export async function listLiveModels(owner: CadOwner, now: Date): Promise<LiveModel[]> {
  return withTenant(owner, () =>
    getDb()
      .select({
        instance: cadInstances,
        deviceName: cadDevices.name,
        linkedProjectId: projects.id,
        linkedModelId: cadProjectLinks.modelId,
        shares: cadProjectLinks.shares,
        linkedProjectName: projects.name,
        linkedProjectStatus: projects.status,
      })
      .from(cadInstances)
      .innerJoin(cadDevices, eq(cadDevices.id, cadInstances.deviceId))
      .leftJoin(cadProjectLinks, and(linksOf(owner), eq(cadProjectLinks.projectKey, cadInstances.projectKey)))
      .leftJoin(
        projects,
        and(eq(projects.id, cadProjectLinks.projectId), eq(projects.organizationId, owner.organizationId), sql`${projects.deletedAt} IS NULL`)
      )
      .where(and(instancesOf(owner), gt(cadInstances.lastSeenAt, liveSince(now))))
      .orderBy(cadInstances.projectName, cadInstances.id)
  )
}

export async function unlinkProject(owner: CadOwner, projectKey: string, projectId: string): Promise<void> {
  await withTenant(owner, () =>
    getDb()
      .delete(cadProjectLinks)
      .where(and(linksOf(owner), eq(cadProjectLinks.projectKey, projectKey), eq(cadProjectLinks.projectId, projectId)))
  )
}

export interface LinkedProject {
  projectKey: string
  projectId: string
  projectName: string
  paused: boolean
  shared: boolean
}

export async function bindingsFor(owner: CadOwner, projectKeys: readonly string[]): Promise<LinkedProject[]> {
  if (projectKeys.length === 0) return []
  return withTenant(owner, () =>
    getDb()
      .select({ projectKey: cadProjectLinks.projectKey, projectId: projects.id, projectName: projects.name, paused: sql<boolean>`${cadModels.pausedAt} IS NOT NULL`, shared: sql<boolean>`${cadModels.id} IS NOT NULL AND ${cadProjectLinks.shares} IS TRUE` })
      .from(cadProjectLinks)
      .innerJoin(projects, eq(projects.id, cadProjectLinks.projectId))
      .leftJoin(cadModels, and(eq(cadModels.id, cadProjectLinks.modelId), eq(cadModels.organizationId, owner.organizationId)))
      .where(and(linksOf(owner), inArray(cadProjectLinks.projectKey, [...projectKeys]), sql`${projects.deletedAt} IS NULL`))
  )
}

export interface SyncChanges {
  connection: boolean
  selection: boolean
  model: boolean
}

const shown = (row: Pick<CadInstance, 'projectKey' | 'projectName' | 'warning' | 'cadVersion' | 'waiting' | 'highlighted'>) =>
  JSON.stringify([row.projectKey, row.projectName, row.warning, row.cadVersion, row.waiting, row.highlighted])
const picked = (selection: CadInstance['selection'] | undefined) => JSON.stringify(selection ? [selection.count, selection.guids] : null)

function differences(before: readonly CadInstance[], reported: readonly CadInstanceReport[], since: Date): SyncChanges {
  const live = new Map(before.filter((row) => row.lastSeenAt > since).map((row) => [row.id, row]))
  const changes: SyncChanges = { connection: live.size !== reported.length, selection: false, model: false }
  for (const instance of reported) {
    const was = live.get(instance.instanceId.toLowerCase())
    if (!was || shown(was) !== shown({ ...instance, cadVersion: instance.archicadVersion })) changes.connection = true
    if (picked(was?.selection) !== picked(instance.selection)) changes.selection = true
    if (was && (was.modelRevision !== instance.modelRevision || was.stateHash !== instance.stateHash)) changes.model = true
  }
  return changes
}

export async function recordSync(device: CadDevice, report: CadSyncRequest, now: Date): Promise<SyncChanges> {
  const owner: CadOwner = { organizationId: device.organizationId, userId: device.userId }
  const problem = writeProblems(report.problems)
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      await tx
        .update(cadDevices)
        .set({
          lastSeenAt: now,
          connectorVersion: report.connectorVersion,
          ...(report.addonVersion ? { addonVersion: report.addonVersion } : {}),
          problem,
          updatesBy: report.machineUpdates ?? null,
        })
        .where(and(devicesOf(owner), eq(cadDevices.id, device.id)))
      const ofDevice = and(instancesOf(owner), eq(cadInstances.deviceId, device.id))
      const before = await tx.select().from(cadInstances).where(ofDevice)
      const ids = report.instances.map((instance) => instance.instanceId)
      await tx.delete(cadInstances).where(and(ofDevice, ids.length > 0 ? notInArray(cadInstances.id, ids) : undefined))
      if (report.instances.length > 0) {
        await tx
          .insert(cadInstances)
          .values(
            report.instances.map((instance) => ({
              ...owner,
              id: instance.instanceId,
              deviceId: device.id,
              projectKey: instance.projectKey,
              projectName: instance.projectName,
              projectKind: instance.projectKind,
              cadVersion: instance.archicadVersion,
              addonVersion: instance.tapirVersion,
              warning: instance.warning,
              modelRevision: instance.modelRevision,
              selection: instance.selection,
              waiting: instance.waiting,
              highlighted: instance.highlighted,
              stateHash: instance.stateHash,
              lastSeenAt: now,
              usedAt: now,
            }))
          )
          .onConflictDoUpdate({
            target: [cadInstances.deviceId, cadInstances.id],
            set: {
              projectKey: sql`excluded.project_key`,
              projectName: sql`excluded.project_name`,
              projectKind: sql`excluded.project_kind`,
              cadVersion: sql`excluded.cad_version`,
              addonVersion: sql`excluded.addon_version`,
              warning: sql`excluded.warning`,
              modelRevision: sql`excluded.model_revision`,
              selection: sql`excluded.selection`,
              waiting: sql`excluded.waiting`,
              highlighted: sql`excluded.highlighted`,
              stateHash: sql`excluded.state_hash`,
              lastSeenAt: sql`excluded.last_seen_at`,
              usedAt: sql`CASE WHEN (${cadInstances.selection}, ${cadInstances.modelRevision}) IS DISTINCT FROM (excluded.selection, excluded.model_revision) THEN excluded.used_at ELSE ${cadInstances.usedAt} END`,
            },
          })
      }
      const wasAway = !device.lastSeenAt || device.lastSeenAt <= liveSince(now)
      const changes = differences(before, report.instances, liveSince(now))
      const otherAddon = Boolean(report.addonVersion) && device.addonVersion !== report.addonVersion
      const otherConnector = device.connectorVersion !== report.connectorVersion || otherAddon || device.updatesBy !== (report.machineUpdates ?? null)
      return { ...changes, connection: changes.connection || wasAway || otherConnector || device.problem !== problem }
    })
  )
}

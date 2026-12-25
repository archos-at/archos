import 'server-only'
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadDevices, cadInstances, type CadDevice, type CadInstance } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadOwner } from './live'
import { stricterTelemetry, type CadTelemetry } from './machine-telemetry'
import { officeReports } from './office-reports'

/** What analytics may know of a computer: its system, its versions and what its IT allows; never its name or what it has open. */
export interface CadComputer {
  id: string
  owner: CadOwner
  platform: string | null
  connectorVersion: string | null
  addonVersion: string | null
  cadLanguage: string | null
  telemetry: CadTelemetry
}

export interface CadProgram {
  cadVersion: string
  tapirVersion: string | null
}

const computerOf = (device: CadDevice): CadComputer => ({
  id: device.id,
  owner: { organizationId: device.organizationId, userId: device.userId },
  platform: device.platform,
  connectorVersion: device.connectorVersion,
  addonVersion: device.addonVersion,
  cadLanguage: device.cadLanguage,
  telemetry: device.telemetry,
})

export async function reportedComputer(device: CadDevice): Promise<CadComputer> {
  const computer = computerOf(device)
  return { ...computer, telemetry: stricterTelemetry(computer.telemetry, await officeReports(device.organizationId)) }
}

export const programOf = (instance: Pick<CadInstance, 'cadVersion' | 'addonVersion'>): CadProgram => ({
  cadVersion: instance.cadVersion,
  tapirVersion: instance.addonVersion,
})

export interface CadPlace {
  computer: CadComputer
  program: CadProgram | null
}

const devicesOf = (owner: CadOwner) => and(eq(cadDevices.organizationId, owner.organizationId), eq(cadDevices.userId, owner.userId))
const instancesOf = (owner: CadOwner) => and(eq(cadInstances.organizationId, owner.organizationId), eq(cadInstances.userId, owner.userId))

/** The person's own computer and, when asked, the program it runs; null once the computer is no longer connected. */
export async function findComputer(owner: CadOwner, deviceId: string, instanceId?: string | null): Promise<CadPlace | null> {
  const found = await withTenant(owner, async () => {
    const [device] = await getDb()
      .select()
      .from(cadDevices)
      .where(and(devicesOf(owner), eq(cadDevices.id, deviceId), eq(cadDevices.credential, 'token')))
      .limit(1)
    if (!device) return null
    const [instance] = instanceId
      ? await getDb()
          .select({ cadVersion: cadInstances.cadVersion, addonVersion: cadInstances.addonVersion })
          .from(cadInstances)
          .where(and(instancesOf(owner), eq(cadInstances.deviceId, deviceId), eq(cadInstances.id, instanceId)))
          .limit(1)
      : []
    return { device, program: instance ? programOf(instance) : null }
  })
  return found && { computer: await reportedComputer(found.device), program: found.program }
}

export type CadComputerFacts = Partial<Pick<CadDevice, 'telemetry' | 'addonVersion' | 'cadLanguage'>>

/** Writes only what differs from the row the caller holds, and answers the row as it stands then. */
export async function recordComputerFacts(device: CadDevice, facts: CadComputerFacts): Promise<CadDevice> {
  const changed = Object.fromEntries(
    Object.entries(facts).filter(([name, value]) => value !== undefined && device[name as keyof CadComputerFacts] !== value)
  ) as CadComputerFacts
  if (Object.keys(changed).length === 0) return device
  const owner = { organizationId: device.organizationId, userId: device.userId }
  await withTenant(owner, () =>
    getDb()
      .update(cadDevices)
      .set(changed)
      .where(and(devicesOf(owner), eq(cadDevices.id, device.id)))
  )
  return { ...device, ...changed }
}

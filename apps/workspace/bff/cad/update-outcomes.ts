import 'server-only'
import { captureServer, type ServerEvent } from '@/lib/analytics/posthog-server'
import { getDb } from '@/lib/db'
import type { CadDevice } from '@/lib/db/schema/cad'
import { cadDeviceUpdates } from '@/lib/db/schema/cad-updates'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadUpdateOutcome, CadUpdateTold } from './update-wire'

export const UPDATE_EVENTS = {
  staged: 'cad_update_staged',
  started: 'cad_update_started',
  installed: 'cad_update_installed',
  failed: 'cad_update_failed',
  rolled_back: 'cad_update_rolled_back',
  withdrawn: 'cad_update_withdrawn',
} as const satisfies Record<CadUpdateOutcome, ServerEvent>

type Telling = Pick<CadDevice, 'id' | 'organizationId' | 'userId' | 'platform' | 'connectorVersion'>

/** Keeps what a computer told of its updates, each once however often it is sent, and counts each the first time it comes. */
export async function recordUpdatesTold(device: Telling, told: readonly CadUpdateTold[], now = new Date()): Promise<number> {
  if (told.length === 0) return 0
  const owner = { organizationId: device.organizationId, userId: device.userId }
  const fromVersion = device.connectorVersion
  const kept = await withTenant(owner, () =>
    getDb()
      .insert(cadDeviceUpdates)
      .values(
        told.map((one) => ({
          ...owner,
          deviceId: device.id,
          version: one.version,
          part: one.part,
          outcome: one.outcome,
          reason: one.reason ?? '',
          fromVersion,
          happenedAt: new Date(Math.min(Date.parse(one.at), now.getTime())),
          receivedAt: now,
        }))
      )
      .onConflictDoNothing()
      .returning({ version: cadDeviceUpdates.version, part: cadDeviceUpdates.part, outcome: cadDeviceUpdates.outcome, reason: cadDeviceUpdates.reason })
  )
  for (const one of kept) {
    captureServer({
      event: UPDATE_EVENTS[one.outcome],
      distinctId: null,
      organizationId: device.organizationId,
      properties: { version: one.version, from_version: fromVersion, part: one.part, system: device.platform, reason: one.reason || null },
    })
  }
  return kept.length
}

import 'server-only'
import { getDb } from '@/lib/db'
import type { CadDevice } from '@/lib/db/schema/cad'
import { cadDeviceUpdates } from '@/lib/db/schema/cad-updates'
import { withTenant } from '@/lib/db/tenant-context'
import { reportedComputer } from './computer-facts'
import { captureCadStep, type CadStep } from './journey'
import type { CadUpdateOutcome, CadUpdateTold } from './update-wire'

export const UPDATE_EVENTS = {
  staged: 'cad_update_staged',
  started: 'cad_update_started',
  installed: 'cad_update_installed',
  failed: 'cad_update_failed',
  rolled_back: 'cad_update_rolled_back',
  withdrawn: 'cad_update_withdrawn',
} as const satisfies Record<CadUpdateOutcome, CadStep>

/** Keeps what a computer told of its updates, each once however often it is sent, and counts each the first time it comes, as far as the computer's IT and its office allow. */
export async function recordUpdatesTold(device: CadDevice, told: readonly CadUpdateTold[], now = new Date()): Promise<number> {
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
  const computer = await reportedComputer(device)
  for (const one of kept) {
    captureCadStep({ owner, computer }, UPDATE_EVENTS[one.outcome], {
      version: one.version,
      from_version: fromVersion,
      part: one.part,
      reason: one.reason || null,
    })
  }
  return kept.length
}

import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent, SYSTEM_ACTORS, type AuditActor } from '@/lib/audit/service'
import { membershipNow } from '@/lib/auth/pinned-session'
import { inPool } from '@/lib/utils/in-pool'
import { removeDeviceWithCalls } from './call-repository'
import { dropCodes, listDevices, ownersOfDevices } from './device-repository'
import { tellPerson, wakeDevice, type CadOwner } from './live'
import { finishRelease } from './sweep'

/** `person`: in their settings. `machine`: from the program itself. `office`: by whoever manages its people. `left`: the person is no member any more. */
export type EndedBecause = 'person' | 'machine' | 'office' | 'left'

export interface Ending {
  because: EndedBecause
  actor: AuditActor
  request?: Request
}

/** Its credential, what still waits for it and what it holds go together. Except from the machine itself, so does a code not used yet: it would let it back in. */
export async function endDevice(owner: CadOwner, deviceId: string, { because, actor, request }: Ending): Promise<void> {
  if (because !== 'machine') await dropCodes(owner)
  const released = await removeDeviceWithCalls(owner, deviceId, new Date())
  if (!released) throw new NotFoundError()
  await wakeDevice(deviceId)
  await finishRelease(owner, released)
  await tellPerson(owner, { kind: 'cad.connection' })
  const { device } = released
  await recordAuditEvent({
    organizationId: owner.organizationId,
    actor,
    action: 'cad.device.ended',
    targetType: 'cad_device',
    targetId: deviceId,
    metadata: { because, personId: owner.userId, name: device.name ?? '', platform: device.platform ?? '' },
    request,
  })
}

async function endDevicesOfLeaver(owner: CadOwner): Promise<void> {
  await dropCodes(owner)
  for (const device of await listDevices(owner)) {
    await endDevice(owner, device.id, { because: 'left', actor: { userId: SYSTEM_ACTORS.cadDevices } }).catch((error: unknown) => {
      if (!(error instanceof NotFoundError)) throw error
    })
  }
}

/** An outage of the directory is no departure: then the machine stays, and is asked about again. */
export async function endedWithMembership(owner: CadOwner): Promise<boolean> {
  if ((await membershipNow(owner)) !== 'left') return false
  await endDevicesOfLeaver(owner)
  return true
}

const PEOPLE_AT_ONCE = 4

export async function sweepLeaversDevices(): Promise<void> {
  const failed: unknown[] = []
  let page = await ownersOfDevices(null)
  while (page.length > 0) {
    await inPool(page, PEOPLE_AT_ONCE, (owner) => endedWithMembership(owner).catch((error: unknown) => failed.push(error)))
    page = await ownersOfDevices(page[page.length - 1])
  }
  if (failed.length > 0) throw failed[0]
}

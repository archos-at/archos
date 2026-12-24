import 'server-only'
import { resolvePerson } from '@/lib/auth/person'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import type { CadDevice } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { findRaisedInboxGroupKeys } from '@/lib/inbox/repository'
import { emitInboxItems, resolveInboxItemsAnchoredUnder } from '@/lib/inbox/service'
import { activeMembersHolding } from '@/lib/organizations/members-holding'
import { versionStanding, type UpdateStanding } from './release-offer'

export const OUTDATED_NOTICE = 'cad.computer_outdated' as const

/** Whoever sees all of the office's computers, as its list of computers asks of them. */
export const OUTDATED_NOTICE_PERMISSION = ORG_PERMISSIONS.membersManage

type Reporting = Pick<CadDevice, 'id' | 'organizationId' | 'userId' | 'name' | 'model' | 'platform'>

/** Tells each who manages the office's people once per computer and newer version that the computer runs an older one and will not take it by itself, and settles what it told once the computer runs the newest. */
export async function tellOfOutdatedComputer(device: Reporting, runs: string, { offer, path }: Pick<UpdateStanding, 'offer' | 'path'>): Promise<number> {
  const { newerVersion, knownNewest } = versionStanding(offer, device, runs)
  const { organizationId } = device
  if (knownNewest) {
    await withTenant({ organizationId }, () =>
      resolveInboxItemsAnchoredUnder({ organizationId, types: [OUTDATED_NOTICE], anchorPrefix: `${device.id}:` })
    )
  }
  if (newerVersion === null || path !== 'tell') return 0
  return withTenant({ organizationId }, async () => {
    const recipients = await activeMembersHolding(organizationId, OUTDATED_NOTICE_PERMISSION)
    const anchorId = `${device.id}:${newerVersion}`
    const groupKey = inboxGroupKey(OUTDATED_NOTICE, 'organization', organizationId, anchorId)
    const raised = await findRaisedInboxGroupKeys(organizationId, recipients.map((recipientUserId) => ({ recipientUserId, groupKey })))
    const untold = recipients.filter((recipientUserId) => !raised.has(`${recipientUserId}\n${groupKey}`))
    if (untold.length === 0) return 0
    const person = (await resolvePerson(organizationId, device.userId).catch(() => null))?.name ?? null
    const computer = device.name ?? device.model ?? device.platform ?? ''
    return emitInboxItems(
      untold.map((recipientUserId) => ({
        organizationId,
        recipientUserId,
        type: OUTDATED_NOTICE,
        resourceType: 'organization',
        resourceId: organizationId,
        anchorId,
        actorUserId: null,
        groupKey,
        payload: { subject: person ? `${computer} (${person})` : computer, excerpt: null, related: newerVersion },
      }))
    )
  })
}

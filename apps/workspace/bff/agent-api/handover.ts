import 'server-only'

import { and, eq } from 'drizzle-orm'
import { recordPlatformAuditEvent, recordPlatformAuditEventOrThrow } from '@/lib/audit/platform-event'
import type { UserSession } from '@/lib/auth/types'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { hasPlatformPermission } from '@/lib/authz/platform'
import { getDb } from '@/lib/db'
import { platformHandovers } from '@/lib/db/schema/platform-handovers'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { HANDOVER_ACTS, type HandoverAct, type HandoversView } from './handover-wire'
import { requireInTheApp } from './person-decision'

const PLATFORM_SCOPE = 'what a platform operator handed over belongs to the operator, not to an office'

export async function handoversOf(userId: string): Promise<HandoversView> {
  const rows = await withPlatformAccess(PLATFORM_SCOPE, () =>
    getDb().select().from(platformHandovers).where(eq(platformHandovers.userId, userId)).limit(HANDOVER_ACTS.length),
  )
  const since = new Map(rows.map((row) => [row.act, row.handedOverAt.toISOString()]))
  return { handovers: HANDOVER_ACTS.map((act) => ({ act, handedOver: since.has(act), since: since.get(act) ?? null })) }
}

/** Nothing is handed over that the audit log did not take; taking back never waits for it. */
export async function setHandover(session: UserSession, act: HandoverAct, handedOver: boolean, request?: Request): Promise<HandoversView> {
  requireInTheApp('Handing a confirmation over to an agent, or taking it back,')
  const event = {
    actor: { userId: session.userId, email: session.email },
    action: 'platform.handover.changed',
    targetType: 'platform_handover',
    targetId: act,
    metadata: { handedOver },
    request,
  } as const
  if (handedOver) {
    await withPlatformAccess(PLATFORM_SCOPE, () =>
      getDb().transaction(async (tx) => {
        const given = await tx.insert(platformHandovers).values({ userId: session.userId, act }).onConflictDoNothing().returning({ act: platformHandovers.act })
        if (given.length > 0) await recordPlatformAuditEventOrThrow(event)
      }),
    )
  } else {
    const taken = await withPlatformAccess(PLATFORM_SCOPE, () =>
      getDb()
        .delete(platformHandovers)
        .where(and(eq(platformHandovers.userId, session.userId), eq(platformHandovers.act, act)))
        .returning({ act: platformHandovers.act }),
    )
    if (taken.length > 0) await recordPlatformAuditEvent(event)
  }
  return handoversOf(session.userId)
}

/** Read on every call, so taking a handover back holds from the next one on; losing the role holds once the cached membership expires, as on every platform route. A failed read asks the person. */
export async function isHandedOver(session: UserSession, act: HandoverAct): Promise<boolean> {
  try {
    const { handovers } = await handoversOf(session.userId)
    if (!handovers.some((handover) => handover.act === act && handover.handedOver)) return false
    return await hasPlatformPermission(session, PLATFORM_PERMISSIONS.settingsManage)
  } catch (error) {
    console.warn(`[Handover] ${act} could not be read, so the person is asked:`, error)
    return false
  }
}

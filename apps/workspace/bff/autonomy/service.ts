import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { workWithoutAskingOn } from '@/lib/organizations/work-without-asking'
import { findWorkMode, saveWorkMode, type ModeOwner } from './repository'
import type { WorkMode, WorkModeView } from './wire'

export async function workModeView(owner: ModeOwner): Promise<WorkModeView> {
  const [mode, allowed] = await Promise.all([findWorkMode(owner), workWithoutAskingOn(owner.organizationId)])
  return { mode: allowed ? mode : 'ask', allowed }
}

async function switchTo(session: AuthorizedSession, mode: WorkMode, becauseOf: { request?: Request; missed?: string }): Promise<void> {
  const previous = await findWorkMode(session)
  await saveWorkMode(session, mode)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'agent.work_mode.chosen',
    targetType: 'user',
    targetId: session.userId,
    metadata: { mode, previous, missed: becauseOf.missed ?? null },
    request: becauseOf.request,
  })
}

export const REPORT_OFF_FOR_OFFICE = 'work-mode-off-for-office'

export async function chooseWorkMode(session: AuthorizedSession, mode: WorkMode, request: Request): Promise<WorkModeView> {
  if (mode === 'report') {
    requirePersonDecision('Letting safe work be done without asking')
    if (!(await workWithoutAskingOn(session.organizationId))) {
      throw new ForbiddenError('This office has every change confirmed. An office admin can allow it again in the office settings.', { reason: REPORT_OFF_FOR_OFFICE })
    }
  }
  await switchTo(session, mode, { request })
  return workModeView(session)
}

/** One result that is not what was announced, and everything asks again until the person switches it on anew. */
export const askAgainAfter = (session: AuthorizedSession, proposalId: string): Promise<void> => switchTo(session, 'ask', { missed: proposalId })

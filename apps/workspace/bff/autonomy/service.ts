import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { workWithoutAskingOn } from '@/lib/organizations/work-without-asking'
import { isBackToAsking, mayStandAlone, type PastDecision, type Standing } from './decide'
import { findWorkMode, listPastDecisions, saveWorkMode, type ModeOwner } from './repository'
import type { WorkMode, WorkModeView } from './wire'

export interface ModeInForce extends Standing {
  since: Date | null
}

export const ownerOf = ({ organizationId, userId }: ModeOwner): ModeOwner => ({ organizationId, userId })

export async function modeInForce(owner: ModeOwner): Promise<ModeInForce> {
  const [chosen, officeAllows] = await Promise.all([findWorkMode(ownerOf(owner)), workWithoutAskingOn(owner.organizationId)])
  return { mode: chosen?.mode ?? 'ask', since: chosen?.since ?? null, officeAllows }
}

export async function pastDecisionsOf(owner: ModeOwner, conversationId: string, { since }: Pick<ModeInForce, 'since'>): Promise<PastDecision[]> {
  return since ? listPastDecisions(ownerOf(owner), conversationId, since) : []
}

export async function workModeView(session: AuthorizedSession, conversationId?: string): Promise<WorkModeView> {
  const inForce = await modeInForce(session)
  const past = conversationId && mayStandAlone(inForce) ? await pastDecisionsOf(session, conversationId, inForce) : []
  return { mode: inForce.officeAllows ? inForce.mode : 'ask', allowed: inForce.officeAllows, backToAsking: isBackToAsking(past) }
}

export const REPORT_OFF_FOR_OFFICE = 'work-mode-off-for-office'

export async function chooseWorkMode(session: AuthorizedSession, mode: WorkMode, request: Request): Promise<WorkModeView> {
  if (mode === 'report') {
    requirePersonDecision('Letting safe work be done without asking')
    if (!(await workWithoutAskingOn(session.organizationId))) {
      throw new ForbiddenError('This office has every change confirmed. An office admin can allow it again in the office settings.', { reason: REPORT_OFF_FOR_OFFICE })
    }
  }
  const previous = (await findWorkMode(ownerOf(session)))?.mode ?? 'ask'
  await saveWorkMode(ownerOf(session), mode)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'agent.work_mode.chosen',
    targetType: 'user',
    targetId: session.userId,
    metadata: { mode, previous },
    request,
  })
  return workModeView(session)
}

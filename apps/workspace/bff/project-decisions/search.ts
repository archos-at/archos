import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { seekDecisions, type SoughtDecisions, type StandingDecision } from './repository'

/** The caller has checked that this person opens these projects. */
export const searchDecisionLog = async (
  session: AuthorizedSession,
  sought: Omit<SoughtDecisions, 'organizationId'>,
  page: { limit: number; offset: number }
): Promise<{ rows: (StandingDecision & { projectName: string })[]; total: number }> =>
  isDecisionLogEnabled(session)
    ? seekDecisions({ ...sought, organizationId: session.organizationId }, { userId: session.userId, leads: false }, page)
    : { rows: [], total: 0 }

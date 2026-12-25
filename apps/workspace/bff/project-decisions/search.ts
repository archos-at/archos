import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { seekDecisions, type SoughtDecisions, type StandingDecision } from './repository'

/** The caller has checked that this person opens these projects. */
export const searchDecisionLog = (
  { organizationId, userId }: AuthorizedSession,
  sought: Omit<SoughtDecisions, 'organizationId'>,
  page: { limit: number; offset: number }
): Promise<{ rows: (StandingDecision & { projectName: string })[]; total: number }> =>
  seekDecisions({ ...sought, organizationId }, { userId, leads: false }, page)

import 'server-only'
import type { BudgetScope } from '@/lib/db/schema/budgets'
import { canManageBudgets } from '@/lib/authz/organizations'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBudgetStatus } from './budget-status'
import { visibleProjectId } from './visible-project'

export interface ConnectionDiagnostics {
  budgetExhausted: boolean
  blockedScope: BudgetScope | null
  canManageBudgets: boolean
}

export async function getConnectionDiagnostics(
  session: AuthorizedSession,
  requested: { projectId?: string } = {},
): Promise<ConnectionDiagnostics> {
  const projectId = await visibleProjectId(session, requested.projectId)
  const status = await getBudgetStatus(session.organizationId, session.userId, projectId)
  return {
    budgetExhausted: status.blocked,
    blockedScope: status.blockedScope,
    canManageBudgets: canManageBudgets(session),
  }
}

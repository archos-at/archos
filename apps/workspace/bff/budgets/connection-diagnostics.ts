import 'server-only'
import type { BudgetScope } from '@/lib/db/schema/budgets'
import { can } from '@/lib/authz/decide'
import { canManageBudgets } from '@/lib/authz/organizations'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBudgetStatus } from './budget-status'

export interface ConnectionDiagnostics {
  budgetExhausted: boolean
  blockedScope: BudgetScope | null
  canManageBudgets: boolean
}

export async function getConnectionDiagnostics(
  session: AuthorizedSession,
  requested: { projectId?: string } = {},
): Promise<ConnectionDiagnostics> {
  const projectId =
    requested.projectId && (await can(session, 'project:view', { type: 'project', id: requested.projectId }))
      ? requested.projectId
      : null
  const status = await getBudgetStatus(session.organizationId, session.userId, projectId)
  return {
    budgetExhausted: status.blocked,
    blockedScope: status.blockedScope,
    canManageBudgets: canManageBudgets(session),
  }
}

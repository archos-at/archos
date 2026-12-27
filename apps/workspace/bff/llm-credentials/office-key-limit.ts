import 'server-only'
import { resolveIngestLimit } from '@/lib/budgets/ingest-allowance'
import { getOrgBudget } from '@/lib/budgets/policy-lookup'
import { creditsToCostUsd, getEffectivePricing } from '@/lib/pricing/service'

const ROOM_ABOVE_THE_BUDGET = 1.25
const LIMIT_USD_WITHOUT_A_BUDGET = 500

export async function officeKeyLimitUsd(organizationId: string): Promise<number> {
  const [budget, pricing] = await Promise.all([getOrgBudget(organizationId, 'credit'), getEffectivePricing()])
  const ingest = await resolveIngestLimit(organizationId, 'credit', budget)
  if (budget.monthlyLimit === null || ingest.limit === null) return LIMIT_USD_WITHOUT_A_BUDGET
  return Math.ceil(creditsToCostUsd(budget.monthlyLimit + ingest.limit, pricing) * ROOM_ABOVE_THE_BUDGET)
}

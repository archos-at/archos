import 'server-only'
import { resolveIngestLimit } from '@/lib/budgets/ingest-allowance'
import { getOrgBudget } from '@/lib/budgets/policy-lookup'
import { creditsToCostUsd, getEffectivePricing } from '@/lib/pricing/service'

const ROOM_ABOVE_THE_BUDGET = 1.25
const LONGEST_MONTH_DAYS = 31
const USD_FOR_AN_UNLIMITED_SHARE = 500
const HIGHEST_LIMIT_OPENROUTER_TAKES_USD = 999_999

export async function officeKeyLimitUsd(organizationId: string): Promise<number> {
  const [budget, pricing] = await Promise.all([getOrgBudget(organizationId, 'credit'), getEffectivePricing()])
  const ingest = await resolveIngestLimit(organizationId, 'credit', budget)
  const usd = (credits: number | null): number =>
    credits === null ? USD_FOR_AN_UNLIMITED_SHARE : creditsToCostUsd(credits, pricing)
  const monthly = budget.monthlyLimit ?? (budget.dailyLimit === null ? null : budget.dailyLimit * LONGEST_MONTH_DAYS)
  return Math.min(Math.ceil((usd(monthly) + usd(ingest.limit)) * ROOM_ABOVE_THE_BUDGET), HIGHEST_LIMIT_OPENROUTER_TAKES_USD)
}

import { z } from 'zod'
import type { PlatformIngestAllowance } from './ingest-allowance-contract'
import type { UsageOverview } from './service'

export const MAX_BUDGET_LIMIT = 99_999_999.9999
export const budgetLimitSchema = z.number().finite().min(0).max(MAX_BUDGET_LIMIT).nullable()

export const platformOrgBudgetPutSchema = z.object({
  unit: z.enum(['credit', 'token']),
  dailyLimit: budgetLimitSchema,
  monthlyLimit: budgetLimitSchema,
  note: z.string().trim().max(500).nullable().optional(),
}).strict()

export type PlatformOrgBudgetInput = z.infer<typeof platformOrgBudgetPutSchema>

export interface PlatformOrgBudget {
  organizationId: string
  unit: PlatformOrgBudgetInput['unit']
  dailyLimit: number | null
  monthlyLimit: number | null
  explicit: boolean
  dayUsed: number
  monthUsed: number
  ingest: PlatformIngestAllowance
  canManage: boolean
}

export interface PlatformOrgUsage {
  organization: { id: string; name: string | null }
  usage: UsageOverview
  members: Array<{ id: string; email: string; name: string | null }>
}

import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import type { OperationName } from '@/lib/agent-api/catalog'

export const PLAN_COMPARE_TOOLS = {
  compare: 'document-revision-compare',
  page: 'plan-compare-page',
  point: 'plan-compare-point',
} as const satisfies { compare: OperationName; page: AppToolName; point: AppToolName }

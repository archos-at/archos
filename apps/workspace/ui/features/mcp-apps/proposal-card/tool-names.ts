import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import type { OperationName } from '@/lib/agent-api/catalog'

export const PROPOSAL_CARD_TOOLS_BY_ROLE = {
  get: 'proposal-get',
  apply: 'proposal-card-apply',
  dismiss: 'proposal-card-dismiss',
} as const satisfies { get: OperationName; apply: AppToolName; dismiss: AppToolName }

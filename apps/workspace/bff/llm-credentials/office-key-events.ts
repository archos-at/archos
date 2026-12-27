import 'server-only'
import { captureServer, SYSTEM_DISTINCT_ID } from '@/lib/analytics/posthog-server'

export type OfficeKeyProblem =
  | 'not_created'
  | 'unreadable'
  | 'gone_at_openrouter'
  | 'disabled_at_openrouter'
  | 'not_maintained'
  | 'no_office_known'
  | 'held_by_nobody'

export function announceOfficeKeyProblem(organizationId: string, problem: OfficeKeyProblem): void {
  captureServer({ event: 'office_model_key_problem', distinctId: SYSTEM_DISTINCT_ID, organizationId, properties: { problem } })
}

export interface OfficeKeySnapshot {
  limitUsd: number
  openrouterUsd: number
  ledgerUsd: number
}

export function announceOfficeKeySnapshot(organizationId: string, snapshot: OfficeKeySnapshot): void {
  captureServer({
    event: 'office_model_key_snapshot',
    distinctId: SYSTEM_DISTINCT_ID,
    organizationId,
    properties: { limit_usd: snapshot.limitUsd, openrouter_usd: snapshot.openrouterUsd, ledger_usd: snapshot.ledgerUsd },
  })
}

export function announceOfficeKeysChecked(): void {
  captureServer({ event: 'office_model_keys_checked', distinctId: SYSTEM_DISTINCT_ID, properties: {} })
}

export function announceModelBalance(balanceUsd: number): void {
  captureServer({ event: 'model_balance_snapshot', distinctId: SYSTEM_DISTINCT_ID, properties: { balance_usd: balanceUsd } })
}

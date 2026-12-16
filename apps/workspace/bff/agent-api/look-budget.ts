import 'server-only'

import { getCached, setCached } from '@/lib/cache'
import type { AgentPrincipal } from './principal'

export interface LooksSpent {
  readonly looks: number
  readonly pages: number
  readonly sheets: number
  readonly regions: number
}

export const LOOK_BUDGET_KEY = 'look_budget'

export const LOOK_WINDOW_MS = 60 * 60 * 1000

const NOTHING_SPENT: LooksSpent = { looks: 0, pages: 0, sheets: 0, regions: 0 }

export function lookBudgetKey(principal: AgentPrincipal, now: number = Date.now()): string {
  const organizationId = principal.session.organizationId
  const turn = principal.credential === 'turn' ? principal.answerMessageId || principal.conversationId : null
  if (turn) return `look-budget:${organizationId}:turn:${turn}`
  const window = Math.floor(now / LOOK_WINDOW_MS)
  return `look-budget:${organizationId}:${principal.credential}:${principal.session.userId}:${principal.clientId ?? 'none'}:${window}`
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0)

export function spentOf(body: unknown): LooksSpent | undefined {
  const spent = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[LOOK_BUDGET_KEY] : undefined
  if (typeof spent !== 'object' || spent === null) return undefined
  const record = spent as Record<string, unknown>
  return { looks: count(record.looks), pages: count(record.pages), sheets: count(record.sheets), regions: count(record.regions) }
}

export function looksSpent(key: string): Promise<LooksSpent> {
  return getCached(key, LOOK_WINDOW_MS, async () => NOTHING_SPENT)
}

export async function keepLooksSpent(key: string, body: unknown): Promise<void> {
  const spent = spentOf(body)
  if (spent) await setCached(key, spent, LOOK_WINDOW_MS)
}

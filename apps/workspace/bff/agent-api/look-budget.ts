import 'server-only'

import { incrementCounter } from '@/lib/cache'
import { CHAT_TURN_DEADLINE_SECONDS } from '../agent-asks/ask-wire'
import type { AgentPrincipal } from './principal'

export interface LooksSpent {
  readonly looks: number
  readonly pages: number
  readonly sheets: number
  readonly regions: number
}

export const LOOK_BUDGET_KEY = 'look_budget'

export const LOOK_WINDOW_MS = 5 * 60 * 1000

export const TURN_LOOKS_KEPT_MS = CHAT_TURN_DEADLINE_SECONDS * 1000

const COUNTED = ['looks', 'pages', 'sheets', 'regions'] as const satisfies readonly (keyof LooksSpent)[]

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

export type LookPeriod = 'turn' | 'five_minutes'

export function lookPeriodOf(principal: AgentPrincipal): LookPeriod {
  return principal.credential === 'turn' && (principal.answerMessageId || principal.conversationId) ? 'turn' : 'five_minutes'
}

export function looksKeptMsOf(principal: AgentPrincipal): number {
  return lookPeriodOf(principal) === 'turn' ? TURN_LOOKS_KEPT_MS : LOOK_WINDOW_MS
}

export interface TakenLook {
  readonly key: string
  readonly keptMs: number
  readonly before: LooksSpent & { readonly period: LookPeriod }
}

export async function takeLook(principal: AgentPrincipal, now: number): Promise<TakenLook> {
  const key = lookBudgetKey(principal, now)
  const keptMs = looksKeptMsOf(principal)
  const [looks, pages, sheets, regions] = await Promise.all(
    COUNTED.map(async (name) => (await incrementCounter(`${key}:${name}`, name === 'looks' ? 1 : 0, keptMs)) ?? 0),
  )
  return { key, keptMs, before: { looks: Math.max(0, looks - 1), pages, sheets, regions, period: lookPeriodOf(principal) } }
}

export async function settleLook({ key, keptMs, before }: TakenLook, body: unknown): Promise<void> {
  const after = spentOf(body) ?? before
  await Promise.all(
    COUNTED.map(async (name) => {
      const more = after[name] - before[name] - (name === 'looks' ? 1 : 0)
      if (more !== 0) await incrementCounter(`${key}:${name}`, more, keptMs)
    }),
  )
}

const SPAN_KEYS: Readonly<Record<string, string>> = {
  period: 'look_period',
  looks: 'looks_used',
  looks_left: 'looks_left',
  pages: 'whole_pages_used',
  pages_left: 'whole_pages_left',
  sheets: 'contact_sheets_used',
  sheets_left: 'contact_sheets_left',
  regions: 'regions_viewed',
}

export function lookBudgetMetadata(body: unknown): Record<string, string | number> | undefined {
  const budget = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[LOOK_BUDGET_KEY] : undefined
  if (typeof budget !== 'object' || budget === null) return undefined
  const given = budget as Record<string, unknown>
  const entries = Object.entries(SPAN_KEYS).flatMap(([key, name]) => {
    const value = given[key]
    return typeof value === 'number' || typeof value === 'string' ? [[name, value] as const] : []
  })
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

const MAX_SAID_CHARS = 300

export function notShownOf(body: unknown): string | undefined {
  const said = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).result : undefined
  return typeof said === 'string' && said !== '' ? said.slice(0, MAX_SAID_CHARS) : undefined
}

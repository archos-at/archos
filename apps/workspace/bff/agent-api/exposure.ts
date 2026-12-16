import { findMergedOperation, variantKeyOfRoute } from './catalog'
import { type AgentWrites, EXPOSURE, type Exposure } from './exposure.config'
import { variantRoutesOf } from './operation'
import type { AgentPrincipal } from './principal'
import { isAgentKind } from '@/lib/agent-kind'

export type AgentDoor = 'office' | 'platform'

export type Audience = 'external' | 'agent' | 'platform'

export function doorOfPrincipal(principal: Pick<AgentPrincipal, 'door'>): AgentDoor {
  return principal.door ?? 'office'
}

export function audienceOf(principal: Pick<AgentPrincipal, 'actor' | 'door'>): Audience {
  if (doorOfPrincipal(principal) === 'platform') return 'platform'
  return isAgentKind(principal.actor) ? 'agent' : 'external'
}

const ROWS = EXPOSURE as Readonly<Record<string, Exposure>>

export function exposureOf(name: string): Exposure | undefined {
  const key = Object.hasOwn(ROWS, name) ? name : variantKeyOfRoute(name)
  return key === undefined ? undefined : ROWS[key]
}

function anyVariant(name: string, test: (route: string) => boolean): boolean | undefined {
  const merged = findMergedOperation(name)
  return merged && variantRoutesOf(merged).some((route) => test(route.name))
}

export function isExposedTo(audience: Audience, name: string): boolean {
  const merged = anyVariant(name, (route) => isExposedTo(audience, route))
  if (merged !== undefined) return merged
  const entry = exposureOf(name)
  if (!entry || entry.withheld) return false
  if (audience === 'external') return entry.external
  if (audience === 'agent') return entry.agent === true || entry.agent === 'tool'
  return entry.platform === true
}

export function isOnDoor(name: string, door: AgentDoor = 'office'): boolean {
  const merged = anyVariant(name, (route) => isOnDoor(route, door))
  if (merged !== undefined) return merged
  const entry = exposureOf(name)
  if (!entry || entry.withheld) return false
  return door === 'platform' ? entry.platform === true : entry.external || entry.agent !== false
}

export function isAppToolFor(audience: Audience, name: string): boolean {
  const entry = exposureOf(name)
  return audience === 'external' && entry?.app === true && !entry.withheld
}

export function nativeToolOf(name: string): string | undefined {
  const native = exposureOf(name)?.agent
  return typeof native === 'string' && native.startsWith('native:') ? native.slice('native:'.length) : undefined
}

export function isPinnedForAgent(name: string): boolean {
  const entry = exposureOf(name)
  return entry?.agent === 'tool' && !entry.withheld
}

export const PINNED_TOOL_GROUP = 'ops'

export function pinnedToolName(name: string): string {
  return name.replaceAll('-', '_')
}

export function agentWritesOf(name: string): AgentWrites {
  return exposureOf(name)?.agentWrites ?? 'propose'
}

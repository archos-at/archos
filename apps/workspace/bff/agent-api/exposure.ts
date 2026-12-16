import { routeNamesOf, variantKeyOfRoute } from './catalog/merged-routes'
import { type AgentWrites, EXPOSURE, type Exposure } from './exposure.config'
import type { AgentPrincipal } from './principal'

export type AgentDoor = 'office' | 'platform'

export type Credential = AgentPrincipal['credential']

export function doorOfPrincipal(principal: Pick<AgentPrincipal, 'door'>): AgentDoor {
  return principal.door ?? 'office'
}

const ROWS = EXPOSURE as Readonly<Record<string, Exposure>>

export function exposureOf(name: string): Exposure | undefined {
  const key = Object.hasOwn(ROWS, name) ? name : variantKeyOfRoute(name)
  return key === undefined ? undefined : ROWS[key]
}

function anyVariant(name: string, test: (route: string) => boolean): boolean {
  return routeNamesOf(name)?.some(test) ?? test(name)
}

const onOffice = (entry: Exposure): boolean => !entry.withheld && entry.platform !== true && entry.office !== false

const isNative = (shortcut: Exposure['shortcut']): boolean => shortcut !== undefined && shortcut !== 'tool'

export function rowOfferedTo(credential: Credential, entry: Exposure): boolean {
  if (!onOffice(entry)) return false
  const turn = entry.needs?.turn
  if (credential === 'turn') return turn !== 'never' && !isNative(entry.shortcut)
  return turn !== 'only'
}

export function isRouteOfferedTo(credential: Credential, name: string): boolean {
  const entry = exposureOf(name)
  return entry !== undefined && rowOfferedTo(credential, entry)
}

export function isOfferedTo(credential: Credential, name: string): boolean {
  return anyVariant(name, (route) => isRouteOfferedTo(credential, route))
}

export function isRouteOnPlatform(name: string): boolean {
  const entry = exposureOf(name)
  return entry !== undefined && !entry.withheld && entry.platform === true
}

export function isRouteOfferedOnDoor(principal: Pick<AgentPrincipal, 'credential' | 'door'>, name: string): boolean {
  return doorOfPrincipal(principal) === 'platform' ? isRouteOnPlatform(name) : isRouteOfferedTo(principal.credential, name)
}

function routeOnDoor(name: string, door: AgentDoor): boolean {
  const entry = exposureOf(name)
  if (!entry) return false
  return door === 'platform' ? isRouteOnPlatform(name) : onOffice(entry)
}

export function isOnDoor(name: string, door: AgentDoor = 'office'): boolean {
  return anyVariant(name, (route) => routeOnDoor(route, door))
}

export function isAppToolFor(credential: Credential, name: string): boolean {
  const entry = exposureOf(name)
  return credential === 'person' && entry?.app === true && !entry.withheld
}

export function nativeToolOf(name: string): string | undefined {
  const native = exposureOf(name)?.shortcut
  return native?.startsWith('native:') ? native.slice('native:'.length) : undefined
}

export function isPinnedForAgent(name: string): boolean {
  const entry = exposureOf(name)
  return entry?.shortcut === 'tool' && !entry.withheld
}

export const PINNED_TOOL_GROUP = 'ops'

const PINNED_TOOL_NAMES: Readonly<Record<string, string>> = { 'document-look': 'look' }

export function pinnedToolName(name: string): string {
  return PINNED_TOOL_NAMES[name] ?? name.replaceAll('-', '_')
}

export function agentWritesOf(name: string): AgentWrites {
  return exposureOf(name)?.agentWrites ?? 'propose'
}

export function licensedTextFor(principal: Pick<AgentPrincipal, 'credential' | 'signedTurn'>, name: string): boolean {
  return exposureOf(name)?.licensedText === 'signed-turn' && principal.credential === 'turn' && Boolean(principal.signedTurn?.decision)
}

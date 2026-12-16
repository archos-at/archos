import type { KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { type AgentNoun, nounOf } from '../agent-nouns'
import { BACKEND_OPERATIONS } from '../backend-operations'
import { DOOR_OPERATIONS } from '../catalog'
import { isRouteExposedTo } from '../exposure'
import {
  AGENT_DOMAINS,
  type AgentDomain,
  type AgentOperation,
  type DoorOperation,
  type OperationTier,
  type Sensitivity,
  isMerged,
  variantRoutesOf,
} from '../operation'

interface OfferedRoute {
  readonly name: string
  readonly domain: AgentDomain
  readonly sensitivity?: Sensitivity
  readonly feature?: KnownFeatureFlag
  readonly tier?: OperationTier
}

const seenByEveryCaller = (route: OfferedRoute): boolean =>
  !route.sensitivity &&
  !route.feature &&
  route.tier !== 'code' &&
  isRouteExposedTo('external', route.name) &&
  isRouteExposedTo('agent', route.name)

const routeOperationsOf = (op: DoorOperation): readonly AgentOperation[] => (isMerged(op) ? variantRoutesOf(op) : [op])

function nounsByDomain(): ReadonlyMap<AgentDomain, ReadonlyMap<AgentNoun, number>> {
  const offered: { name: string; domain: AgentDomain }[] = [
    ...DOOR_OPERATIONS.flatMap((op) =>
      routeOperationsOf(op)
        .filter(seenByEveryCaller)
        .map((route) => ({ name: op.name, domain: route.domain })),
    ),
    ...BACKEND_OPERATIONS.filter(seenByEveryCaller),
  ]
  const found = new Map<AgentDomain, Map<AgentNoun, number>>()
  for (const { name, domain } of offered) {
    const noun = nounOf(name)
    if (!noun) continue
    const counts = found.get(domain) ?? new Map<AgentNoun, number>()
    counts.set(noun, (counts.get(noun) ?? 0) + 1)
    found.set(domain, counts)
  }
  return found
}

export function capabilityLines(): string[] {
  const found = nounsByDomain()
  return AGENT_DOMAINS.flatMap((domain) => {
    const counts = found.get(domain)
    if (!counts) return []
    const nouns = [...counts]
      .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
      .map(([noun]) => noun.replaceAll('-', ' '))
    return [`- ${domain}: ${nouns.join(', ')}`]
  })
}

export const CAPABILITY_LIST = `What you can work on, by search-operations domain:\n${capabilityLines().join('\n')}`

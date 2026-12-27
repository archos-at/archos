import type { OperationName } from '@/lib/agent-api/catalog'
import type { PostHogEvent } from '@/lib/analytics/posthog'
import type { ServerEvent } from '@/lib/analytics/posthog-server'
import type { KnownFeatureFlag } from '@/lib/authz/feature-flags'
import type { OrgPermission, ProjectPermission } from '@/lib/authz/permissions'
import type { AppRoute } from '@/lib/navigation/app-routes'
import type { AGENT_EVENTS } from '@/shared/vocabularies.generated'

export type ProductEvent = PostHogEvent | ServerEvent | (typeof AGENT_EVENTS)[number]

export interface NarrowedUse {
  readonly event: ProductEvent
  readonly where: Readonly<Record<string, readonly (string | null)[]>>
}

export type Use = ProductEvent | NarrowedUse

export interface Feature {
  readonly partOf?: string
  /** An office needs every one of them, and those of the features this is a part of. */
  readonly flags?: readonly KnownFeatureFlag[]
  readonly needs?: readonly (OrgPermission | ProjectPermission)[]
  /** Nobody can start it any more. What it made stays, and the help says nothing about it. */
  readonly retired?: true
  readonly uses?: readonly Use[]
  readonly visits?: readonly AppRoute[]
  readonly opens?: AppRoute | null
  readonly clicks?: readonly string[]
  readonly agentTools?: readonly string[]
  readonly operations?: readonly OperationName[]
  readonly gap?: string
  readonly proof: string
}

/** Compiles only while nothing is left over; the error names what is. */
export type Nothing<Leftover extends never> = Leftover

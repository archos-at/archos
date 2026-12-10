import 'server-only'
import { captureServer } from '@/lib/analytics/posthog-server'
import type { RevisionBasis } from './revision-links'

export const REVISION_LINK_SOURCES = ['upload', 'plan', 'details'] as const
export type RevisionLinkFrom = (typeof REVISION_LINK_SOURCES)[number]

interface LinkActor {
  organizationId: string
  userId: string
}

export function markRevisionLinked(actor: LinkActor, newerId: string, from: RevisionLinkFrom, likely: boolean): void {
  captureServer({
    event: 'document_revision_linked',
    distinctId: actor.userId,
    organizationId: actor.organizationId,
    properties: { document_id: newerId, from, likely },
  })
}

export function markLikelyPredecessor(actor: LinkActor, newerId: string, basis: RevisionBasis): void {
  captureServer({
    event: 'document_revision_likely',
    distinctId: actor.userId,
    organizationId: actor.organizationId,
    properties: { document_id: newerId, basis },
  })
}

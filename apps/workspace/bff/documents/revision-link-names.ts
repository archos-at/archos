import 'server-only'
import { captureServer } from '@/lib/analytics/posthog-server'
import { getBackendUrl } from '@/lib/backend-url'
import { internalServiceHeaders } from '@/lib/internal-auth'
import type { CollectionFileRef } from './collection-file-ref'
import { parseRevisionLinkNames, type RawRevisionLinkFields, type RevisionBasis, type RevisionLinkNames } from './revision-links'

const FETCH_TIMEOUT_MS = 5000
const LISTING_TTL_MS = 15_000

interface ListedDocument extends RawRevisionLinkFields {
  file_name?: unknown
  document_id?: unknown
  superseded_by_id?: unknown
}

interface CollectionLinks {
  byId: Map<string, RevisionLinkNames | null>
  byName: Map<string, RevisionLinkNames | null>
  ambiguousNames: Set<string>
}

interface Listed {
  links: Promise<CollectionLinks | null>
  expiresAt: number
}

const listings = new Map<string, Listed>()

function linksOf(rows: readonly ListedDocument[]): CollectionLinks {
  const links: CollectionLinks = { byId: new Map(), byName: new Map(), ambiguousNames: new Set() }
  for (const row of rows) {
    if (typeof row.file_name !== 'string' || row.file_name.length === 0) continue
    const documentId = typeof row.document_id === 'string' && row.document_id.length > 0 ? row.document_id : null
    if (documentId === null && links.byName.has(row.file_name)) {
      links.ambiguousNames.add(row.file_name)
      continue
    }
    if (documentId !== null && links.byId.has(documentId)) continue
    const names = parseRevisionLinkNames({ ...row, superseded_by: row.superseded_by_id ?? row.superseded_by })
    if (documentId === null) links.byName.set(row.file_name, names)
    else links.byId.set(documentId, names)
  }
  return links
}

async function listCollection(collectionName: string): Promise<CollectionLinks | null> {
  try {
    const backendUrl = getBackendUrl()
    const response = await fetch(`${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/documents`, {
      headers: internalServiceHeaders(backendUrl),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body: unknown = await response.json()
    return Array.isArray(body) ? linksOf(body as ListedDocument[]) : null
  } catch {
    return null
  }
}

function listFresh(collectionName: string): Promise<CollectionLinks | null> {
  const links = listCollection(collectionName)
  listings.set(collectionName, { links, expiresAt: Date.now() + LISTING_TTL_MS })
  void links.then((value) => {
    if (value === null && listings.get(collectionName)?.links === links) listings.delete(collectionName)
  })
  return links
}

function listed(collectionName: string): Promise<CollectionLinks | null> {
  const known = listings.get(collectionName)
  return known && known.expiresAt > Date.now() ? known.links : listFresh(collectionName)
}

export async function readRevisionLinkNames(ref: CollectionFileRef): Promise<RevisionLinkNames | null> {
  const links = await listed(ref.collectionName)
  if (!links) return null
  const byId = ref.documentId ? links.byId.get(ref.documentId) : undefined
  if (byId !== undefined) return byId
  if (links.ambiguousNames.has(ref.filename)) return null
  return links.byName.get(ref.filename) ?? null
}

export interface Replacement {
  older: string
  newer: string
}

export async function readReplacements(collectionName: string): Promise<Replacement[]> {
  const links = await listed(collectionName)
  if (!links) return []
  return [...links.byId, ...links.byName].flatMap(([older, names]) =>
    names?.supersededBy && !links.ambiguousNames.has(older) ? [{ older, newer: names.supersededBy }] : [],
  )
}

/** Reads the collection's links again; false when the document service could not be read. */
export async function refreshRevisionLinkNames(collectionName: string): Promise<boolean> {
  return (await listFresh(collectionName)) !== null
}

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

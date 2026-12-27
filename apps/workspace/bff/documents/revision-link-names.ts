import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { captureServer } from '@/lib/analytics/posthog-server'
import { getBackendUrl } from '@/lib/backend-url'
import { internalServiceHeaders } from '@/lib/internal-auth'
import type { CollectionFileRef } from './collection-file-ref'
import { parseRevisionFacts, type RevisionFacts } from './revision-facts'
import { parseRevisionLinkNames, type RawRevisionLinkFields, type RevisionBasis, type RevisionLinkNames } from './revision-links'

const FETCH_TIMEOUT_MS = 5000
const LISTING_TTL_MS = 15_000
const LISTING_MIN_AGE_MS = 1_000
const READING_UNAVAILABLE_HEADER = 'X-Reading-Unavailable'

interface ListedDocument extends RawRevisionLinkFields {
  file_name?: unknown
  document_id?: unknown
  superseded_by_id?: unknown
  revision_facts?: unknown
}

export interface CollectionDocument {
  id: string
  filename: string
  names: RevisionLinkNames | null
  facts: RevisionFacts | null
}

interface CollectionLinks {
  documents: Map<string, CollectionDocument>
  all: CollectionDocument[]
  byFilename: Map<string, CollectionDocument[]>
  byId: Map<string, RevisionLinkNames | null>
  byName: Map<string, RevisionLinkNames | null>
  ambiguousNames: Set<string>
}

interface Listed {
  links: Promise<CollectionLinks | null>
  readAt: number
  expiresAt: number
}

const listings = new Map<string, Listed>()

function linksOf(rows: readonly ListedDocument[]): CollectionLinks {
  const links: CollectionLinks = { documents: new Map(), all: [], byFilename: new Map(), byId: new Map(), byName: new Map(), ambiguousNames: new Set() }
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
    else {
      links.byId.set(documentId, names)
      links.documents.set(documentId, { id: documentId, filename: row.file_name, names, facts: parseRevisionFacts(row.revision_facts) })
    }
  }
  links.all = [...links.documents.values()]
  links.byFilename = Map.groupBy(links.all, (document) => document.filename)
  return links
}

async function listCollection(collectionName: string): Promise<CollectionLinks | null> {
  try {
    const backendUrl = getBackendUrl()
    const response = await agentHostFetch(`${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/documents`, {
      headers: internalServiceHeaders(backendUrl),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok || response.headers.has(READING_UNAVAILABLE_HEADER)) return null
    const body: unknown = await response.json()
    return Array.isArray(body) ? linksOf(body as ListedDocument[]) : null
  } catch {
    return null
  }
}

function listFresh(collectionName: string): Promise<CollectionLinks | null> {
  for (const [name, { expiresAt }] of listings) if (expiresAt <= Date.now()) listings.delete(name)
  const links = listCollection(collectionName)
  listings.set(collectionName, { links, readAt: Date.now(), expiresAt: Date.now() + LISTING_TTL_MS })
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
  const byName = links.byName.get(ref.filename)
  if (byName !== undefined || ref.documentId) return byName ?? null
  const named = links.byFilename.get(ref.filename) ?? []
  return named.length === 1 ? named[0].names : null
}

/** Every document of the collection that has an id, with what its links and its title block say. */
export async function readCollectionDocuments(collectionName: string): Promise<CollectionDocument[] | null> {
  const links = await listed(collectionName)
  return links?.all ?? null
}

/** A sheet read since the listing was fetched is not in it as read: such a listing is fetched again. */
export async function catchUpWithReading(collectionName: string, readIds: readonly string[]): Promise<void> {
  const known = listings.get(collectionName)
  if (!known || readIds.length === 0 || Date.now() - known.readAt < LISTING_MIN_AGE_MS) return
  const links = await known.links
  if (links && readIds.some((id) => !links.documents.get(id)?.facts)) await listFresh(collectionName)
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

export interface LinkActor {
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

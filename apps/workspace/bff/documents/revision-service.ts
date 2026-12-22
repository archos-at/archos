import 'server-only'
import { keepNumbersAboveReplaced } from '@/lib/annotations/repository'
import { BadRequestError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { refreshSearchRows } from '@/lib/search/refresh-rows'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { getAccessibleDocument } from './access'
import { collectionFileRef } from './collection-file-ref'
import { hasPassedScreening, internalRead } from './document-reader'
import { changeSummaryAgainst, type RevisionBasis, type RevisionLinks } from './revision-links'
import { loadShownRevisionLinks } from './shown-revision-links'
import {
  markLikelyPredecessor,
  markRevisionLinked,
  readRevisionLinkNames,
  refreshRevisionLinkNames,
  type RevisionLinkFrom,
} from './revision-link-names'
import { announceChosenRevision, announceNewRevision } from './revision-notify'
import { declareOrLeaveToReconcile } from './declare-changed'
import { storedFilingChoice } from './filing-choice'
import { personFactsOf } from './person-facts'
import { findDocumentInOrg } from './repository/lookup'
import { forgetChosenRevision, markChosenRevisionUnlinked, setSupersededBy } from './repository/person-facts'

const BACKEND_TIMEOUT_MS = 10_000

const UNKNOWN_DOCUMENT_WAITS_MS = [1_000, 4_000] as const

export interface RevisionLinkResult {
  id: string
  revision: RevisionLinks | null
  older: { id: string; revision: RevisionLinks | null }
}

const revisionUrl = (backendUrl: string, collectionName: string): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/revision`

async function loadForLinking(session: AuthorizedSession, documentId: string): Promise<Document> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  if (!hasPassedScreening(doc)) throw new NotFoundError()
  if (doc.scope === 'session') throw new BadRequestError('A chat attachment has no Fassungen', { reason: 'session_document' })
  if (doc.lifecycle !== 'active') throw new BadRequestError('An archived document has no Fassungen', { reason: 'archived' })
  return doc
}

interface LinkActor {
  organizationId: string
  userId: string
}

async function putLink(actor: LinkActor, newer: Document, older: Document, linked: boolean, reopen = false): Promise<void> {
  if (!collectionFileRef(newer) || !collectionFileRef(older)) throw new NotFoundError()

  let res: Response
  try {
    res = await fetch(revisionUrl(getBackendUrl(), newer.collectionName), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...internalServiceHeaders(getBackendUrl()),
        'x-organization-id': actor.organizationId,
        'x-user-id': actor.userId,
      },
      body: JSON.stringify({ newer: newer.filename, older: older.filename, newer_id: newer.id, older_id: older.id, linked, ...(reopen ? { reopen } : {}) }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    })
  } catch {
    throw new UpstreamError('Could not reach the document service')
  }
  if (res.status === 404) throw new NotFoundError()
  if (res.status === 400 || res.status === 409 || res.status === 422) {
    throw new BadRequestError('The document service refused this Fassung link')
  }
  if (!res.ok) throw new UpstreamError('The document service rejected the Fassung update')
}

export async function setRevisionLink(
  session: AuthorizedSession,
  newerId: string,
  olderId: string,
  linked: boolean,
  request: Request,
  from: RevisionLinkFrom = 'details',
  reopen = false,
): Promise<RevisionLinkResult> {
  if (newerId === olderId) throw new BadRequestError('A document is not its own earlier Fassung', { reason: 'same_document' })

  const newer = await loadForLinking(session, newerId)
  const older = await loadForLinking(session, olderId)
  if (newer.collectionName !== older.collectionName) {
    throw new BadRequestError('Both documents must be in the same collection', { reason: 'different_collection' })
  }

  const likely = linked && (await suggestedBasis(newer, older)) !== null
  await putLink(session, newer, older, linked, reopen && !linked)
  await markSuperseded(session.organizationId, newer, older, linked)
  await settleChosenRevision(session.organizationId, newer, older, linked)
  if (linked) markRevisionLinked(session, newer.id, from, likely)

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.revision_changed',
    targetType: 'document',
    targetId: newer.id,
    metadata: { olderDocumentId: older.id, linked, ...(reopen && !linked ? { reopened: true } : {}), collectionName: newer.collectionName },
    request,
  })

  const reader = await shelfReaderFor(session, newer)
  const [facts] = await Promise.all([
    loadShownRevisionLinks(session, [newer, older], reader, { fresh: true }),
    refreshSearchRows(session.organizationId, [newer, older]),
  ])
  const newerRevision = facts.get(newer.id) ?? null

  if (linked) {
    void announceNewRevision({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      newerId: newer.id,
      olderId: older.id,
      changeSummary: changeSummaryAgainst(newerRevision?.changeSummary ?? null, older.id),
    })
  }

  return {
    id: newer.id,
    revision: newerRevision,
    older: { id: older.id, revision: facts.get(older.id) ?? null },
  }
}

async function suggestedBasis(newer: Document, older: Document): Promise<RevisionBasis | null> {
  const ref = collectionFileRef(newer)
  const suggestion = ref ? (await readRevisionLinkNames(ref))?.suggestion : null
  return suggestion && (suggestion.of === older.id || suggestion.of === older.filename) ? suggestion.basis : null
}

async function markSuperseded(organizationId: string, newer: Document, older: Document, linked: boolean): Promise<void> {
  if (!linked && personFactsOf(older).supersededBy !== newer.id) return
  await setSupersededBy(organizationId, older.id, linked ? newer.id : null)
  if (linked) await keepNumbersAboveReplaced(organizationId, older.id, newer.id)
  await declareOrLeaveToReconcile(organizationId, [older.id], 'Fassung link')
}

async function settleChosenRevision(organizationId: string, newer: Document, older: Document, linked: boolean): Promise<void> {
  const chosen = storedFilingChoice(newer)?.revisionOfId
  if (chosen && (linked || chosen === older.id)) await forgetChosenRevision(organizationId, newer.id)
}

const linkable = (newer: Document, older: Document): boolean =>
  older.id !== newer.id && older.collectionName === newer.collectionName && older.lifecycle === 'active' && hasPassedScreening(older)

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type ChosenLink = 'linked' | 'spent' | 'refused' | 'failed'

async function stillChosen(organizationId: string, newer: Document, olderId: string): Promise<boolean> {
  const fresh = await findDocumentInOrg(newer.id, organizationId, internalRead('ingest'))
  return fresh ? storedFilingChoice(fresh)?.revisionOfId === olderId : false
}

async function linkedAlready(newer: Document, older: Document): Promise<boolean> {
  const ref = collectionFileRef(newer)
  if (!ref) return false
  if (!(await refreshRevisionLinkNames(newer.collectionName))) {
    throw new UpstreamError('Could not read whether the document service holds the chosen Fassung link')
  }
  const supersedes = (await readRevisionLinkNames(ref))?.supersedes ?? []
  return supersedes.includes(older.id) || supersedes.includes(older.filename)
}

async function putLinkOnceKnown(actor: LinkActor, newer: Document, older: Document): Promise<ChosenLink> {
  const waits: number[] = [...UNKNOWN_DOCUMENT_WAITS_MS]
  for (;;) {
    if (!(await stillChosen(actor.organizationId, newer, older.id))) return 'spent'
    try {
      await putLink(actor, newer, older, true)
      return 'linked'
    } catch (error) {
      const wait = waits.shift()
      if (!(error instanceof NotFoundError) || wait === undefined) throw error
      await pause(wait)
    }
  }
}

async function putChosenLink(actor: LinkActor, newer: Document, older: Document, attempt: { last: boolean }): Promise<ChosenLink> {
  try {
    return await putLinkOnceKnown(actor, newer, older)
  } catch (error) {
    if (error instanceof BadRequestError) {
      await forgetChosenRevision(actor.organizationId, newer.id)
      return 'refused'
    }
    if (error instanceof UpstreamError) {
      if (!(await stillChosen(actor.organizationId, newer, older.id))) return 'spent'
      if (await linkedAlready(newer, older)) return 'linked'
    }
    if (!attempt.last || !(error instanceof NotFoundError || error instanceof UpstreamError)) throw error
    console.warn(`[revisions] the Fassung chosen at the upload of ${newer.id} did not link; its plan asks instead:`, error)
    await markChosenRevisionUnlinked(actor.organizationId, newer.id)
    return 'failed'
  }
}

export async function linkChosenRevision(organizationId: string, newer: Document, attempt: { last: boolean }): Promise<boolean> {
  const olderId = storedFilingChoice(newer)?.revisionOfId
  if (!olderId) return false
  const older = await findDocumentInOrg(olderId, organizationId, internalRead('ingest'))
  if (!older || !linkable(newer, older)) {
    await forgetChosenRevision(organizationId, newer.id)
    return false
  }
  const actor = { organizationId, userId: newer.createdBy }
  const basis = await suggestedBasis(newer, older)
  if ((await putChosenLink(actor, newer, older, attempt)) !== 'linked') return false
  await finishChosenRevision(organizationId, newer, older)
  if (basis) markLikelyPredecessor(actor, newer.id, basis)
  markRevisionLinked(actor, newer.id, 'upload', basis !== null)
  return true
}

/** What a link the choice at upload made still owes, once the document service holds it; run again, it changes nothing. */
export async function finishChosenRevision(organizationId: string, newer: Document, older: Document): Promise<void> {
  await markSuperseded(organizationId, newer, older, true)
  await forgetChosenRevision(organizationId, newer.id)
  await announceChosenRevision(organizationId, newer, older.id)
}

import 'server-only'
import { keepPassageMarksCurrent } from '@/lib/annotations/passage-marks'
import { filedInOf } from '@/lib/audit/document-names'
import { recordAuditEvent } from '@/lib/audit/service'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { withSystemReader } from '@/lib/db/tenant-context'
import { internalRead } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { leftToTheSweep } from '@/lib/documents/stale-pending'
import { promoteVersionToPublished } from '@/lib/documents/version-repository'
import { draftIsStale } from '@/lib/documents/version-standing'
import { declareDocuments } from '@/lib/files/declaration'
import { onPageSettled } from './mentions'
import { settlesByItself, type PageHold } from './page-wire'
import { listPagesToSettle, listUntimedAgentEdits, passScreening, stopSettling, type PageToSettle } from './repository'
import { holdsOn } from './screening'
import { readWorkingCopy, storedText, type WorkingCopy } from './working-copy'

export const PAGE_SETTLES_AFTER_MS = 2 * 60_000
export const PAGES_SETTLED_AT_ONCE = 200

export const settlesAfter = (now: Date): Date => new Date(now.getTime() + PAGE_SETTLES_AFTER_MS)

export interface SettledBy {
  userId: string
  email: string | null
}

export type Settling = { settled: true } | { settled: false; held: PageHold[] }

const LOST: Settling = { settled: false, held: [] }

export async function settleDraft(document: Document, draft: DocumentVersion, by: SettledBy): Promise<Settling> {
  const { id, organizationId } = document
  if (!draft.fileId || !draft.contentHash) return LOST
  const text = await storedText(organizationId, draft.fileId)
  const held = await holdsOn(organizationId, text)
  if (held.length > 0) return { settled: false, held }

  const promoted = await promoteVersionToPublished(
    draft.id,
    id,
    organizationId,
    { state: 'draft', round: 'none', contentHash: draft.contentHash },
    { state: 'published', origin: 'filing', publishedBy: by.userId, publishedAt: new Date(), screenedHash: draft.contentHash },
    undefined,
    draft.baseVersionId,
  )
  if (!promoted) return LOST

  await keepPassageMarksCurrent({ organizationId, documentId: id, from: draft.baseVersionId, to: promoted.version.id })

  await passScreening(id, organizationId, draft.contentHash)
  await declareDocuments(organizationId, [id]).catch(leftToTheSweep(id))
  publishShelfChanged(organizationId, documentShelf(document))
  await recordAuditEvent({
    organizationId,
    actor: { userId: by.userId, email: by.email },
    action: 'document.version.published',
    targetType: 'document',
    targetId: id,
    filedIn: filedInOf(document),
    metadata: {
      versionId: promoted.version.id,
      versionNumber: promoted.version.versionNumber,
      state: promoted.version.state,
      projectId: document.projectId ?? '',
    },
  })
  await onPageSettled(promoted.version, text, by.userId)
  return { settled: true }
}

/** A version of the text as it reads now, before the page went quiet. What waits for a person, or is held back, stays a draft. */
export async function keepAsItReads(document: Document): Promise<void> {
  await readWorkingCopy(document, async ({ draft, page, published, standing }) => {
    if (!draft || !settlesByItself(standing) || draftIsStale(draft, published?.id ?? null)) return
    await settleDraft(document, draft, { userId: page?.editedBy ?? draft.createdBy, email: null })
  })
}

export interface PageSweep {
  settled: number
  held: number
  left: number
  failed: number
}

async function pagesDue(now: Date): Promise<PageToSettle[]> {
  const timed = await listPagesToSettle(now, PAGES_SETTLED_AT_ONCE)
  const room = PAGES_SETTLED_AT_ONCE - timed.length
  return room > 0 ? [...timed, ...(await listUntimedAgentEdits(new Date(now.getTime() - PAGE_SETTLES_AFTER_MS), room))] : timed
}

export async function settleQuietPages(now: Date = new Date()): Promise<PageSweep> {
  const sweep: PageSweep = { settled: 0, held: 0, left: 0, failed: 0 }
  for (const due of await pagesDue(now)) {
    try {
      const settling = await withSystemReader(due.organizationId, 'ingestion-recovery', () => settlePage(due, now))
      if (settling.settled) sweep.settled += 1
      else if (settling.held.length > 0) sweep.held += 1
      else sweep.left += 1
    } catch (error) {
      console.error(`[pages] could not settle page ${due.documentId}`, error)
      sweep.failed += 1
    }
  }
  return sweep
}

async function settlePage(due: PageToSettle, dueBy: Date): Promise<Settling> {
  const document = await findDocumentInOrg(due.documentId, due.organizationId, internalRead('reloaded'))
  const isQuiet = ({ page, standing }: WorkingCopy): boolean => settlesByItself(standing) && (!page?.settlesAt || page.settlesAt <= dueBy)
  const settling = document
    ? await readWorkingCopy(document, async (working) =>
        working.draft && isQuiet(working) ? settleDraft(document, working.draft, { userId: due.editedBy, email: null }) : LOST,
      )
    : LOST
  await stopSettling(due.documentId, due.organizationId, dueBy, settling.settled || settling.held.length === 0 ? null : settling.held)
  return settling
}

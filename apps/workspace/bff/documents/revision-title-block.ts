import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { findTitleBlockPage } from '@/lib/sheets/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { documentReadFamily } from './document-status'
import { reconcileDocumentStatuses } from './reconcile-status'
import { listIssuedRevisions, stampTitleBlock, type RevisionRow } from './sheet-revisions-repository'
import { OLDER_TITLE_BLOCK_REASON, type OlderTitleBlock, type TitleBlockReading } from './sheet-revisions-wire'
import { readUploadedTitleBlock } from './title-block-pdf'
import { hasReading, isOlderTitleBlock } from './title-block-reading'

const PRINTED_INDEX = /^(?:plan[-\s]?)?(?:index|idx|rev(?:ision)?)\.?\s*:?\s*/i

function printedCode(value: string | null | undefined): string | null {
  const code = value?.trim().replace(PRINTED_INDEX, '').trim() ?? ''
  return code.length >= 1 && code.length <= 16 ? code : null
}

export const stampedReading = (row: Pick<RevisionRow, 'titleBlockCode' | 'titleBlockIssuedOn'>): TitleBlockReading => ({
  code: row.titleBlockCode,
  issuedOn: row.titleBlockIssuedOn,
})

async function liveReading(session: AuthorizedSession, doc: Document): Promise<{ reading: TitleBlockReading; contentHash: string | null } | null> {
  const [[reconciled], page] = await Promise.all([
    reconcileDocumentStatuses([doc], session.organizationId, 'read'),
    shelfReaderFor(session, doc).then((reader) => findTitleBlockPage(session.organizationId, doc.id, reader)),
  ])
  if (!reconciled || documentReadFamily(reconciled.status) !== 'readable') return null
  const facts = reconciled.revisionFacts
  const reading = { code: printedCode(facts?.revision) ?? printedCode(page?.revisionIndex), issuedOn: facts?.revisionDate ?? null }
  return hasReading(reading) ? { reading, contentHash: reconciled.contentHash } : null
}

/** The current revision's title block: its stamp, else the live reading, then stamped so it outlives the next upload. */
export async function currentTitleBlock(
  session: AuthorizedSession,
  doc: Document,
  rows: readonly RevisionRow[]
): Promise<{ row: RevisionRow | null; reading: TitleBlockReading }> {
  const row = rows.find((candidate) => candidate.id === doc.publishedVersionId) ?? rows.find((candidate) => candidate.state === 'published') ?? null
  if (row && hasReading(stampedReading(row))) return { row, reading: stampedReading(row) }
  const live = await liveReading(session, doc).catch(() => null)
  if (!live) return { row, reading: { code: null, issuedOn: null } }
  if (row && live.contentHash !== null && live.contentHash === row.contentHash) {
    await stampTitleBlock(session.organizationId, row.id, live.reading).catch((error: unknown) =>
      console.warn('[revisions] keeping the title block on the revision failed', error)
    )
    return { row: { ...row, titleBlockCode: live.reading.code, titleBlockIssuedOn: live.reading.issuedOn }, reading: live.reading }
  }
  return { row, reading: live.reading }
}

export async function keepCurrentTitleBlock(session: AuthorizedSession, doc: Document): Promise<void> {
  await currentTitleBlock(session, doc, await listIssuedRevisions(session.organizationId, doc.id))
}

/** Whether an upload about to become the next revision of `doc` prints an older title block than the current one. */
export async function olderTitleBlockOf(session: AuthorizedSession, doc: Document, file: Blob): Promise<OlderTitleBlock | null> {
  const rows = await listIssuedRevisions(session.organizationId, doc.id)
  const { row, reading: current } = await currentTitleBlock(session, doc, rows)
  if (!hasReading(current)) return null
  const where = await findTitleBlockPage(session.organizationId, doc.id, await shelfReaderFor(session, doc))
  const reading = await readUploadedTitleBlock(file, { page: where?.page ?? 1, box: where?.titleBlock ?? null })
  if (!hasReading(reading) || !isOlderTitleBlock(reading, current)) return null
  return { reason: OLDER_TITLE_BLOCK_REASON, file: reading, current: { ...current, number: row?.versionNumber ?? null } }
}

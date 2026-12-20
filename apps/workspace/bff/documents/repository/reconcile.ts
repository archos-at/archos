import 'server-only'
import { and, eq, lt, lte, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { withTenant } from '@/lib/db/tenant-context'
import { documentQuarantineDecisions } from '@/lib/db/schema/document-quarantine-decisions'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents, type Document } from '@/lib/db/schema/documents'
import { auditedQuarantineReasons } from '@/lib/upload-screening/quarantine'
import { documentVisibleTo, heldAtRest, internalRead } from '../visibility'
import { READING_KEY, type FilesStateChange } from '@/lib/files/state-mapping'
import { IN_FLIGHT_DOCUMENT_STATUSES } from '../document-status'

export const dispatchedHash = sql<string | null>`${documents.metadata} ->> 'ingestContentHash'`

async function recordVersionVerdict(
  tx: DbTransaction,
  documentId: string,
  organizationId: string,
  verdict: { judgedHash: string | null; passed: boolean },
): Promise<void> {
  if (!verdict.judgedHash) return
  await tx
    .update(documentVersions)
    .set({ screenedHash: verdict.passed ? verdict.judgedHash : null })
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
        eq(documentVersions.contentHash, verdict.judgedHash),
      ),
    )
}

export interface AppliedFilesState {
  before: Document
  after: Document
}

export type FilesStateSource = 'told' | 'declared'

function settlesAtHeldRevision(before: Document, change: FilesStateChange): boolean {
  return !IN_FLIGHT_DOCUMENT_STATUSES.has(before.status) && before.status !== 'cancelled' && change.status !== before.status
}

export async function applyFilesState(
  organizationId: string,
  documentId: string,
  revision: number,
  decide: (row: Document) => FilesStateChange | null,
  andThen?: (after: Document, tx: DbTransaction) => Promise<unknown>,
  source: FilesStateSource = 'told',
): Promise<AppliedFilesState | null> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(documents)
        .where(
          and(
            eq(documents.id, documentId),
            eq(documents.organizationId, organizationId),
            source === 'declared' ? lte(documents.filesRevision, revision) : lt(documents.filesRevision, revision),
            documentVisibleTo(internalRead('ingest')),
          ),
        )
        .for('update')
      if (!before) return null
      const change = decide(before)
      if (!change) return null
      if (before.filesRevision === revision && !settlesAtHeldRevision(before, change)) return null
      const [after] = await tx
        .update(documents)
        .set({
          status: change.status,
          errorMessage: change.errorMessage,
          quarantine: change.quarantine,
          ingestFailureCategory: change.failure.category,
          ingestRetryable: change.failure.retryable,
          ...(change.screeningOutcome ? { screeningOutcome: change.screeningOutcome } : {}),
          ...(change.screenedHash !== undefined ? { screenedHash: change.screenedHash } : {}),
          metadata: change.metadata,
          filesRevision: revision,
          updatedAt: new Date(),
        })
        .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId)))
        .returning()
      if (change.judged) {
        await recordVersionVerdict(tx, documentId, organizationId, change.judged)
      }
      if (change.status === 'quarantined' && before.status !== 'quarantined') {
        await tx
          .insert(documentQuarantineDecisions)
          .values({
            organizationId,
            documentId,
            jobId: `files:${revision}`,
            scope: after.scope,
            projectId: after.projectId,
            folderId: after.folderId,
            filename: after.filename.slice(0, 500),
            reasons: auditedQuarantineReasons(change.quarantine),
            reasonsOmitted: change.quarantine?.omitted ?? 0,
            checked: change.quarantine?.checked ?? '',
            uploadedBy: after.createdBy,
          })
          .onConflictDoNothing({ target: [documentQuarantineDecisions.documentId, documentQuarantineDecisions.jobId] })
      }
      if (andThen) await andThen(after, tx)
      return { before, after }
    }),
  )
}

export async function rememberReading(
  organizationId: string,
  documentId: string,
  revision: number,
  reading: Record<string, unknown>,
): Promise<boolean> {
  const db = getDb()
  const remembered = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({ metadata: sql`jsonb_set(coalesce(${documents.metadata}, '{}'::jsonb), ${'{' + READING_KEY + '}'}::text[], ${JSON.stringify(reading)}::jsonb)` })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.filesRevision, revision),
          eq(documents.status, 'completed'),
          documentVisibleTo(internalRead('ingest')),
        ),
      )
      .returning({ id: documents.id }),
  )
  return remembered.length > 0
}

export async function markScreeningReleased(
  documentId: string,
  organizationId: string,
  release: { contentHash: string; releasedBy: string; releasedAt: Date },
): Promise<boolean> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const updated = await tx
        .update(documents)
        .set({
          status: 'uploaded',
          errorMessage: null,
          quarantine: null,
          ingestFailureCategory: null,
          ingestRetryable: null,
          screeningOutcome: 'released',
          screenedHash: release.contentHash,
          screeningReleasedHash: release.contentHash,
          screeningReleasedBy: release.releasedBy,
          screeningReleasedAt: release.releasedAt,
          updatedAt: release.releasedAt,
        })
        .where(
          and(
            eq(documents.id, documentId),
            eq(documents.organizationId, organizationId),
            heldAtRest(),
            eq(documents.contentHash, release.contentHash),
          ),
        )
        .returning({ id: documents.id })
      if (updated.length === 0) return false
      await recordVersionVerdict(tx, documentId, organizationId, { judgedHash: release.contentHash, passed: true })
      return true
    }),
  )
}

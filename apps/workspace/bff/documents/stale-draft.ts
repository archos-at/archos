import 'server-only'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { STALE_DRAFT_REASON, type Behind, type DocumentVersionTransition, type StaleDraft } from './lifecycle-types'
import { OlderTitleBlockError } from './older-revision'
import { draftIsStale } from './version-standing'
import { findDocumentVersion } from './version-repository'

export class StaleDraftError extends ConflictError {
  constructor(readonly stale: StaleDraft) {
    super(
      `A newer version (v${stale.current.versionNumber}) became current after this draft was started. Compare them; only a person may send overNewer: accept to let the draft go over it.`,
      stale,
    )
  }
}

export interface CurrentnessChoice {
  overNewer?: 'warn' | 'accept'
  overOlder?: 'warn' | 'accept'
  actingHuman?: boolean
}

function ref(version: Pick<DocumentVersion, 'id' | 'versionNumber'>) {
  return { versionId: version.id, versionNumber: version.versionNumber }
}

export async function staleDraftOf(
  organizationId: string,
  document: Pick<Document, 'id' | 'publishedVersionId'>,
  draft: DocumentVersion,
): Promise<StaleDraft | null> {
  if (!draftIsStale(draft, document.publishedVersionId) || !document.publishedVersionId) return null
  const [current, base] = await Promise.all([
    findDocumentVersion(document.publishedVersionId, document.id, organizationId),
    draft.baseVersionId ? findDocumentVersion(draft.baseVersionId, document.id, organizationId) : null,
  ])
  if (!current) return null
  return {
    reason: STALE_DRAFT_REASON,
    draft: ref(draft),
    base: base ? ref(base) : null,
    current: {
      ...ref(current),
      publishedBy: current.publishedBy,
      publishedAt: current.publishedAt?.toISOString() ?? null,
      changeNote: current.changeNote ?? null,
    },
    compare: { from: base?.id ?? draft.id, to: current.id },
  }
}

/** What a draft's standing says when it is behind the current version. */
export function behindOf(
  draft: Pick<DocumentVersion, 'state' | 'baseVersionId'>,
  currentVersionId: string | null,
  numberOf: (versionId: string) => number | null,
): Behind | null {
  if (!['draft', 'in_review', 'changes_requested'].includes(draft.state)) return null
  if (!currentVersionId || !draftIsStale(draft, currentVersionId)) return null
  const currentNumber = numberOf(currentVersionId)
  if (currentNumber === null) return null
  return {
    baseVersionNumber: draft.baseVersionId ? numberOf(draft.baseVersionId) : null,
    currentVersionId,
    currentVersionNumber: currentNumber,
  }
}

/**
 * The guard where a draft becomes current (`file`, `approve`). A stale draft
 * answers 409 `stale_draft` until a person accepts; then its base moves to the
 * current version. The agent's accept is never honoured. Answers the base the
 * publish writes, and the version it expects to replace.
 */
export async function assertDraftMayBecomeCurrent(
  session: AuthorizedSession,
  document: Document,
  draft: DocumentVersion,
  transition: Pick<DocumentVersionTransition, 'requires' | 'promotes'>,
  choice: CurrentnessChoice,
): Promise<{ baseVersionId?: string | null; expectedCurrentVersionId?: string | null }> {
  if (!transition.requires.current) return {}
  const personSaysYes = (value: 'warn' | 'accept' | undefined) => value === 'accept' && choice.actingHuman !== false
  const stale = await staleDraftOf(session.organizationId, document, draft)
  if (stale && !personSaysYes(choice.overNewer)) throw new StaleDraftError(stale)
  if (draft.restoredFromVersionId && !personSaysYes(choice.overOlder)) {
    const { olderRestoredTitleBlock } = await import('./restore-version')
    const older = await olderRestoredTitleBlock(session, document, draft)
    if (older) throw new OlderTitleBlockError(older)
  }
  return {
    ...(stale ? { baseVersionId: document.publishedVersionId } : {}),
    expectedCurrentVersionId: document.publishedVersionId,
  }
}

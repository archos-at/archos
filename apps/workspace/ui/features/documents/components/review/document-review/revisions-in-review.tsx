'use client'

import { useState, type ReactNode } from 'react'
import { documentVersionFileUrl } from '@/lib/documents/urls'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { useHoldToPeek } from '../../../hooks/use-hold-to-peek'
import { useRevisionUpload } from '../../../hooks/use-revision-upload'
import { OlderRevisionBar } from '../../revisions/older-revision-bar'
import { OlderRevisionPanel } from '../../revisions/older-revision-panel'
import { OlderTitleBlockWarning } from '../../revisions/older-title-block-warning'
import { RevisionUploadedToast } from '../../revisions/revision-uploaded-toast'
import { RevisionsMenu } from '../../revisions/revisions-menu'
import { RevisionChangesChip } from '../revision-changes/changes-chip'
import { PinsNotPlaced } from '../revision-changes/pins-not-placed'
import { RevisionSegment, type ShownRevision } from '../revision-changes/revision-segment'
import type { OpenMark } from '../review-panel'

export interface RevisionsInReview {
  menu: ReactNode
  changes: ReactNode
  src: string
  corner: ReactNode
  top: ReactNode
  panel: ReactNode
  current: boolean
}

type Minutes = { day: string; open: () => void } | null

export function useRevisionsInReview(
  review: DocumentReview,
  { drawing, open, minutesOf }: { drawing: boolean; open: OpenMark; minutesOf: (reviewId: string) => Minutes }
): RevisionsInReview {
  const { revisions, revisionChanges, documentId } = review
  const [picked, setPicked] = useState<{ documentId: string; shown: ShownRevision } | null>(null)
  const facts = revisionChanges.changes?.revision ?? null
  const aligned = revisionChanges.changes?.comparisons.find((row) => row.state === 'aligned' && row.olderVersionId) ?? null
  const numbers = facts?.number && facts.olderNumber ? { newer: facts.number, older: facts.olderNumber } : null
  const current = revisions.current
  const comparing = drawing && revisions.isCurrent && revisionChanges.state === 'aligned' && aligned !== null && numbers !== null
  const peeking = useHoldToPeek(comparing)
  const shown: ShownRevision = peeking ? 'older' : picked?.documentId === documentId ? picked.shown : 'newer'
  const selected = review.annotations.find((annotation) => annotation.id === review.selectedId)
  const upload = useRevisionUpload({
    documentId,
    reviewDueOn: review.round.review?.dueOn ?? null,
    onUploaded: () => {
      void revisions.reload()
      void revisionChanges.refresh().catch(() => {})
    },
  })
  const compare = () => {
    revisions.backToCurrent()
    setPicked({ documentId, shown: 'newer' })
    if (!revisionChanges.lensOn) revisionChanges.toggleLens()
  }

  return {
    current: revisions.isCurrent,
    menu:
      drawing && revisions.shown ? (
        <>
          <RevisionsMenu
            revisions={revisions.revisions}
            failed={revisions.listFailed}
            shownNumber={revisions.shown.number}
            onOpen={revisions.openRevision}
            onCompare={revisionChanges.state === 'aligned' ? compare : undefined}
            comparesWith={facts?.olderNumber ?? null}
            onUpload={review.writable ? upload.pick : undefined}
          />
          <input {...upload.input} accept="application/pdf" data-testid="review-revision-file" />
        </>
      ) : null,
    changes: drawing && revisions.isCurrent ? <RevisionChangesChip revisionChanges={revisionChanges} annotations={review.annotations} personId={review.me} /> : null,
    src: comparing && shown === 'older' && aligned?.olderVersionId ? documentVersionFileUrl(aligned.olderDocumentId, aligned.olderVersionId) : revisions.fileUrl,
    corner:
      comparing && numbers ? (
        <RevisionSegment
          older={numbers.older}
          newer={numbers.newer}
          shown={shown}
          onShow={(next) => setPicked({ documentId, shown: next })}
          hint={selected?.kind === 'change'}
        />
      ) : null,
    top: (
      <>
        {!revisions.isCurrent && revisions.shown && current && (
          <OlderRevisionBar revision={revisions.shown} currentNumber={current.number} onBack={revisions.backToCurrent} />
        )}
        {drawing && revisions.isCurrent && revisionChanges.state === 'failed' && <PinsNotPlaced number={facts?.number ?? null} />}
        {upload.note && <RevisionUploadedToast note={upload.note} />}
        {upload.older && (
          <OlderTitleBlockWarning older={upload.older} busy={upload.busy} onUploadAnyway={() => void upload.uploadAnyway()} onCancel={upload.cancel} />
        )}
      </>
    ),
    panel:
      !revisions.isCurrent && revisions.view ? (
        <OlderRevisionPanel
          view={revisions.view}
          items={review.annotations}
          selectedId={review.selectedId}
          onOpen={open}
          minutes={revisions.view.review ? minutesOf(revisions.view.review.id) : null}
        />
      ) : null,
  }
}

'use client'

import { TriangleAlert } from 'lucide-react'
import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ComparisonReasonCode } from '@/lib/drawing-reviews/changes-wire'
import type { RevisionChanges } from '../../../hooks/use-revision-changes'
import { failureReasons } from '../../../lib/revision-changes'
import type { SourceLoader } from '../../revision-compare/types'
import { AlignByPointsDialog } from './align-by-points-dialog'
import { useReasonWords } from './reason-words'

/** Points help where the two sheets could not be laid on each other; they do not help a scan, a missing file or a redrawn sheet. */
const POINTS_HELP: ReadonlySet<ComparisonReasonCode> = new Set(['axes_unread', 'page_size', 'few_shared', 'points_apart'])

/** The panel's word when a revision could not be compared (v20): why, that nothing is listed or pinned, and two grid points to fix it. */
export function AlignmentFailed({
  revisionChanges,
  documentId,
  loadSource,
}: {
  revisionChanges: Pick<RevisionChanges, 'changes' | 'state' | 'align'>
  documentId: string
  loadSource?: SourceLoader
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState(false)
  const { changes, state, align } = revisionChanges
  const reasonWords = useReasonWords(changes?.revision ?? null)
  if (!changes || (state !== 'failed' && state !== 'pending')) return null
  const failed = changes.comparisons.find((row) => row.state === 'failed')
  const waiting = changes.comparisons.find((row) => row.state === 'pending' && row.pickedBy)
  if (!failed && !waiting) return null
  const older = changes.revision?.olderNumber ?? null
  const reasons = failureReasons(changes.comparisons)
  const pointsHelp = reasons.some((reason) => POINTS_HELP.has(reason.reason))
  return (
    <section className="bg-sheet border-border mx-3 flex flex-col gap-2 rounded-[10px] border p-3 shadow-xs" data-testid="revision-alignment-failed" aria-live="polite">
      <h3 className="text-warning inline-flex items-center gap-1.5 text-sm font-medium">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {older ? t('review.revisionChanges.failedHeader', { older }) : t('review.revisionChanges.failedHeaderPlain')}
      </h3>
      {waiting && !failed ? (
        <p className="text-muted-foreground text-xs">{t('review.revisionChanges.failed.pending')}</p>
      ) : (
        <>
          {reasons.length > 0 && <p className="text-muted-foreground text-xs">{reasons.map(reasonWords).join(' ')}</p>}
          {pointsHelp && failed && (
            <>
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} data-attr="review-align-points-open" data-testid="revision-align-open">
                  {t('review.revisionChanges.failed.align')}
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">{t('review.revisionChanges.failed.explain')}</p>
              <AlignByPointsDialog
                open={open}
                onOpenChange={setOpen}
                page={failed.page}
                older={{ id: failed.olderDocumentId, versionId: failed.olderVersionId, filename: 'older.pdf', number: older }}
                newer={{ id: documentId, filename: 'newer.pdf', number: changes.revision?.number ?? null }}
                onAlign={align}
                loadSource={loadSource}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}

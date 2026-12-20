'use client'

import { GitCompareArrows, Info, TriangleAlert } from 'lucide-react'
import type { JSX } from 'react'
import { Toggletip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import type { RevisionChanges } from '../../../hooks/use-revision-changes'
import { changesHeader, failureReasons } from '../../../lib/revision-changes'
import { useReasonWords } from './reason-words'

/** The header line of a new revision (v11, v20): what it changed and what the reader still notes, which turns the lens on and off; or why it could not be compared. */
export function RevisionChangesChip({
  revisionChanges,
  annotations,
  personId,
}: {
  revisionChanges: Pick<RevisionChanges, 'changes' | 'state' | 'lensOn' | 'toggleLens'>
  annotations: readonly AnnotationView[]
  personId: string | null
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const reasonWords = useReasonWords(revisionChanges.changes?.revision ?? null)
  const { changes, state, lensOn, toggleLens } = revisionChanges
  if (!changes || state === 'none') return null
  const older = changes.revision?.olderNumber ?? null
  if (state === 'pending') {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1.5 text-sm" data-testid="revision-changes-chip" data-state="pending">
        <GitCompareArrows className="size-4 shrink-0" aria-hidden />
        {older ? t('review.revisionChanges.headerPending', { older }) : t('review.revisionChanges.headerPendingPlain')}
      </span>
    )
  }
  if (state === 'failed') {
    const reasons = failureReasons(changes.comparisons)
    return (
      <span className="text-warning inline-flex items-center gap-1.5 text-sm font-medium" data-testid="revision-changes-chip" data-state="failed">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {older ? t('review.revisionChanges.failedHeader', { older }) : t('review.revisionChanges.failedHeaderPlain')}
        {reasons.length > 0 && (
          <Toggletip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t('review.revisionChanges.differencesExplain')}
                data-attr="review-changes-failed-explain"
                className="touch-target rounded-inline focus-visible:ring-ring/60 inline-flex size-4 items-center justify-center outline-none focus-visible:ring-2"
              >
                <Info className="size-3.5" aria-hidden />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-80">{reasons.map(reasonWords).join(' ')}</TooltipContent>
          </Toggletip>
        )}
      </span>
    )
  }
  const header = changesHeader(annotations, changes, personId)
  const words = header.olderNumber
    ? header.toNote > 0
      ? t('review.revisionChanges.headerToNote', { changes: header.changes, older: header.olderNumber, toNote: header.toNote })
      : t('review.revisionChanges.header', { changes: header.changes, older: header.olderNumber })
    : t('review.revisionChanges.headerPlain', { changes: header.changes })
  return (
    <button
      type="button"
      aria-pressed={lensOn}
      aria-label={`${words}. ${t('review.revisionChanges.lens')}`}
      onClick={toggleLens}
      data-attr="review-changes-lens-toggle"
      data-testid="revision-changes-chip"
      data-state="aligned"
      className={cn(
        'rounded-control focus-visible:ring-ring/60 inline-flex h-8 max-w-full min-w-0 items-center gap-1.5 px-2.5 text-sm whitespace-nowrap outline-none focus-visible:ring-2 pointer-coarse:h-11',
        lensOn ? 'bg-desk text-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <GitCompareArrows className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{words}</span>
    </button>
  )
}

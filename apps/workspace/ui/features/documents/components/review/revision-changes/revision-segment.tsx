'use client'

import type { JSX } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export type ShownRevision = 'older' | 'newer'

/** "Revision 3 | Revision 4" over the sheet (v11, v15): which revision it shows; B held shows the older in place. */
export function RevisionSegment({
  older,
  newer,
  shown,
  onShow,
  hint = false,
}: {
  older: number
  newer: number
  shown: ShownRevision
  onShow: (shown: ShownRevision) => void
  hint?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div className="flex flex-col items-start gap-2" data-testid="revision-segment">
      <ToggleGroup
        type="single"
        segmented
        size="sm"
        value={shown}
        onValueChange={(value) => (value === 'older' || value === 'newer' ? onShow(value) : null)}
        aria-label={t('review.revisionChanges.segment')}
      >
        <ToggleGroupItem value="older" data-attr="review-revision-older-show">
          {t('review.revisionChanges.revision', { number: older })}
        </ToggleGroupItem>
        <ToggleGroupItem value="newer" data-attr="review-revision-newer-show">
          {t('review.revisionChanges.revision', { number: newer })}
        </ToggleGroupItem>
      </ToggleGroup>
      {shown === 'older' ? (
        <span className="bg-foreground text-background rounded-control px-2 py-0.5 text-xs font-medium" data-testid="revision-showing" role="status">
          {t('review.revisionChanges.showing', { number: older })}
        </span>
      ) : (
        hint && (
          <span className="bg-foreground text-background rounded-control inline-flex items-center gap-2 py-1 pr-1 pl-2.5 text-xs font-medium" data-testid="revision-peek-hint">
            {t('review.revisionChanges.holdToPeek')}
            <Kbd className="h-5">B</Kbd>
          </span>
        )
      )}
    </div>
  )
}

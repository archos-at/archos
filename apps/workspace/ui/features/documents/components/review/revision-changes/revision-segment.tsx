'use client'

import type { JSX } from 'react'
import { MoveHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export type ShownRevision = 'older' | 'newer'

/** "Revision 3 | Revision 4" over the sheet (v11, v15): which revision it shows; B held shows the older in place, and Swipe opens the two under a slider. */
export function RevisionSegment({
  older,
  newer,
  shown,
  onShow,
  onSwipe,
  hint = false,
}: {
  older: number
  newer: number
  shown: ShownRevision
  onShow: (shown: ShownRevision) => void
  onSwipe?: () => void
  hint?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div className="flex flex-col items-start gap-2" data-testid="revision-segment">
      <div className="flex items-center gap-1.5">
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
        {onSwipe && (
          <Button type="button" variant="secondary" size="sm" className="gap-1.5 pointer-coarse:h-11" onClick={onSwipe} data-testid="revision-swipe" data-attr="review-revision-swipe">
            <MoveHorizontal className="size-3.5" aria-hidden />
            {t('review.revisionChanges.swipe')}
          </Button>
        )}
      </div>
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

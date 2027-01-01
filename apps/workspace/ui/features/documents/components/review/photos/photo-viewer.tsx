'use client'

import type { JSX } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { InsetStage } from '@/components/ui/inset-stage'
import { useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'

/** One message's photos large, the one at `index`; ← → step through them, Esc closes. */
export function PhotoViewer({
  sources,
  index,
  onIndexChange,
  testId = 'review-photo-viewer',
}: {
  sources: readonly string[]
  /** Null while closed. */
  index: number | null
  onIndexChange: (index: number | null) => void
  testId?: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const at = index === null ? 0 : Math.min(Math.max(index, 0), Math.max(sources.length - 1, 0))
  const source = sources[at]
  const step = (by: number): void => {
    if (sources[at + by] !== undefined) onIndexChange(at + by)
  }
  useBackCloses(index !== null && source !== undefined, () => onIndexChange(null))
  return (
    <Dialog open={index !== null && source !== undefined} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent
        mobilePresentation="fullscreen"
        instant
        closeLabel={t('review.photos.close')}
        data-testid={testId}
        onKeyDown={(event) => {
          if (sources.length < 2 || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
          if (event.key === 'ArrowRight') step(1)
          else if (event.key === 'ArrowLeft') step(-1)
          else return
          event.preventDefault()
        }}
        className="flex h-[90dvh] w-[calc(100vw-2*max(2.5vw,env(safe-area-inset-left),env(safe-area-inset-right)))] max-w-5xl flex-col gap-3 p-4 sm:max-w-5xl sm:p-5 phone:h-dvh phone:max-h-dvh phone:w-screen phone:max-w-none phone:gap-0 phone:p-0"
      >
        <DialogHeader className="shrink-0 pr-10 text-left phone:gap-1 phone:pt-[max(0.75rem,env(safe-area-inset-top))] phone:pr-[calc(env(safe-area-inset-right)+3.75rem)] phone:pb-2 phone:pl-[max(1rem,env(safe-area-inset-left))]">
          <DialogTitle className="text-base">{t('review.photos.viewerTitle', { position: at + 1, count: sources.length })}</DialogTitle>
          <DialogDescription className="text-xs">{t('review.photos.viewerDescription')}</DialogDescription>
          {sources.length > 1 && (
            <div className="flex items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="secondary" disabled={at === 0} data-attr="review-photo-previous" data-testid={`${testId}-previous`} onClick={() => step(-1)}>
                <ChevronLeft aria-hidden />
                {t('review.photos.previous')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={at === sources.length - 1}
                data-attr="review-photo-next"
                data-testid={`${testId}-next`}
                onClick={() => step(1)}
              >
                {t('review.photos.next')}
                <ChevronRight aria-hidden />
              </Button>
            </div>
          )}
        </DialogHeader>
        <InsetStage className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto overscroll-contain p-3 phone:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {source !== undefined && (
            // oxlint-disable-next-line nextjs/no-img-element -- the photo answers only with the reader's session, which the image optimizer does not carry
            <img key={source} src={source} alt="" className="h-auto max-h-full w-auto max-w-full object-contain" data-testid={`${testId}-image`} />
          )}
        </InsetStage>
      </DialogContent>
    </Dialog>
  )
}

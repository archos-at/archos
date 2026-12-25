'use client'

import type { JSX } from 'react'
import { RotateCw, X } from 'lucide-react'
import { PresentChips } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'

export interface StripPhoto {
  key: string
  /** Null while the small copy is still being made. */
  src: string | null
  caption?: string
  /** Did not go up; `onRetry` sends it again. */
  failed?: boolean
}

/** A message's photos as 168 × 78 crops in a row, each opening large; with `onRemove`, a draft's × takes one back. */
export function PhotoStrip({
  photos,
  onOpen,
  onRemove,
  onRetry,
  className,
  testId = 'review-photos',
}: {
  photos: readonly StripPhoto[]
  onOpen?: (index: number) => void
  onRemove?: (key: string) => void
  onRetry?: (key: string) => void
  className?: string
  testId?: string
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (photos.length === 0) return null
  return (
    <ul className={cn('mt-2 flex flex-wrap gap-2.5', className)} data-testid={testId}>
      <PresentChips>
        {photos.map((photo, index) => (
          <li key={photo.key} className="relative w-42 max-w-full" data-testid={`${testId}-item`}>
            <button
              type="button"
              className="bg-muted ring-border focus-visible:ring-ring block h-19.5 w-full overflow-hidden rounded-control ring-1 focus-visible:ring-2 disabled:cursor-default"
              aria-label={t('review.photos.open', { position: index + 1, count: photos.length })}
              disabled={!photo.src || !onOpen}
              data-attr="review-photo-open"
              data-testid={`${testId}-open`}
              onClick={() => onOpen?.(index)}
            >
              {photo.src ? (
                // oxlint-disable-next-line nextjs/no-img-element -- the photo answers only with the reader's session, which the image optimizer does not carry
                <img src={photo.src} alt="" loading="lazy" decoding="async" className={cn('size-full object-cover', photo.failed && 'opacity-50')} />
              ) : (
                <Skeleton className="size-full rounded-none" aria-hidden />
              )}
            </button>
            {photo.caption && <p className="text-muted-foreground mt-1 truncate text-[11px] leading-4">{photo.caption}</p>}
            {photo.failed && onRetry && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-1 h-7 w-full gap-1.5 px-2 text-xs pointer-coarse:h-11 [&_svg]:size-3.5"
                data-attr="review-photo-retry"
                data-testid={`${testId}-retry`}
                onClick={() => onRetry(photo.key)}
              >
                <RotateCw aria-hidden />
                {t('review.photos.retry')}
              </Button>
            )}
            {onRemove && (
              <button
                type="button"
                className="bg-background/90 text-foreground hover:bg-desk absolute top-1 right-1 flex size-5 items-center justify-center rounded-full shadow-xs pointer-coarse:size-11 pointer-coarse:-top-3 pointer-coarse:-right-3 pointer-coarse:bg-transparent pointer-coarse:shadow-none [&_svg]:size-3"
                aria-label={t('review.photos.remove')}
                title={t('review.photos.remove')}
                data-attr="review-photo-remove"
                data-testid={`${testId}-remove`}
                onClick={() => onRemove(photo.key)}
              >
                <span className="pointer-coarse:bg-background/90 flex size-5 items-center justify-center rounded-full pointer-coarse:shadow-xs">
                  <X aria-hidden />
                </span>
              </button>
            )}
          </li>
        ))}
      </PresentChips>
    </ul>
  )
}

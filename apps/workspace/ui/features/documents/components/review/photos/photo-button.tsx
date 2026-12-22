'use client'

import { useRef, type JSX } from 'react'
import { Camera, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { AnnotationPhotos } from '../../../hooks/use-annotation-photos'
import { PHOTO_ACCEPT } from '../../../lib/annotation-photo'

/** Picks photos for the message being written; a pasted or dropped one arrives through `usePhotoDrop`. */
export function PhotoButton({
  photos,
  className,
  testId = 'review-photo',
  from = 'library',
}: {
  photos: AnnotationPhotos
  className?: string
  testId?: string
  /** `camera` opens the camera itself, and shows only under a finger. */
  from?: 'library' | 'camera'
}): JSX.Element {
  const camera = from === 'camera'
  const t = useTranslations(filesCopy)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn('text-muted-foreground hover:text-foreground size-7 shrink-0 rounded-control pointer-coarse:size-11 [&_svg]:size-3.5 pointer-coarse:[&_svg]:size-5', camera && 'hidden pointer-coarse:inline-flex', className)}
        aria-label={t(camera ? 'review.photos.take' : 'review.photos.add')}
        title={t(camera ? 'review.photos.take' : 'review.photos.addHint')}
        disabled={!photos.canAdd}
        data-attr={camera ? 'review-photo-take' : 'review-photo-add'}
        data-testid={`${testId}-add`}
        onClick={() => input.current?.click()}
      >
        {camera ? <Camera aria-hidden /> : <ImageIcon aria-hidden />}
      </Button>
      <input
        ref={input}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple={!camera}
        capture={camera ? 'environment' : undefined}
        hidden
        tabIndex={-1}
        data-testid={`${testId}-input`}
        onChange={(event) => {
          photos.add(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ''
        }}
      />
    </>
  )
}

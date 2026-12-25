'use client'

import { useState, type ClipboardEvent, type DragEvent, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MAX_ANNOTATION_PHOTO_BYTES, MAX_DRAFT_PHOTOS, MAX_PHOTOS_PER_MESSAGE } from '@/lib/annotation-photos/wire'
import { filesMeant } from '@/shared/utils/clipboard-files'
import type { AnnotationPhotos } from '../../../hooks/use-annotation-photos'
import { photoFilesOf } from '../../../lib/annotation-photo'
import { PhotoStrip } from './photo-strip'
import { PhotoViewer } from './photo-viewer'

/** The photos of a message still being written: each with its ×, and why the last one did not join. */
export function DraftPhotos({ photos, testId = 'review-draft-photos' }: { photos: AnnotationPhotos; testId?: string }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState<number | null>(null)
  const shown = photos.drafts.filter((draft) => draft.previewUrl)
  if (photos.drafts.length === 0 && !photos.problem) return null
  return (
    <>
      <PhotoStrip
        photos={photos.drafts.map((draft) => ({
          key: draft.key,
          src: draft.previewUrl,
          caption: draft.state === 'uploading' ? t('review.photos.uploading') : undefined,
          failed: draft.state === 'failed',
        }))}
        onOpen={(index) => {
          const key = photos.drafts[index]?.key
          const at = shown.findIndex((draft) => draft.key === key)
          if (at >= 0) setOpen(at)
        }}
        onRemove={photos.remove}
        onRetry={photos.retry}
        testId={testId}
      />
      <Arrival>
        {photos.problem && (
          <FieldError className="mt-1" data-testid={`${testId}-problem`}>
            {t(`review.photos.problems.${photos.problem}`, {
              max: photos.problem === 'too-many' ? MAX_PHOTOS_PER_MESSAGE : MAX_DRAFT_PHOTOS,
              maxMb: MAX_ANNOTATION_PHOTO_BYTES / (1024 * 1024),
            })}
          </FieldError>
        )}
      </Arrival>
      <PhotoViewer sources={shown.map((draft) => draft.previewUrl as string)} index={open} onIndexChange={setOpen} testId={`${testId}-viewer`} />
    </>
  )
}

const carriesFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer.types).includes('Files')

/** Paste a screenshot into the composer, or drop a photo onto it: both join the photos of the message. */
export function usePhotoDrop(photos: AnnotationPhotos | undefined): {
  dragging: boolean
  handlers: {
    onPaste?: (event: ClipboardEvent) => void
    onDragOver?: (event: DragEvent) => void
    onDragLeave?: (event: DragEvent) => void
    onDrop?: (event: DragEvent) => void
  }
} {
  const [dragging, setDragging] = useState(false)
  if (!photos) return { dragging: false, handlers: {} }
  return {
    dragging,
    handlers: {
      onPaste: (event) => {
        const pasted = photoFilesOf(filesMeant(event.clipboardData))
        if (pasted.length === 0) return
        event.preventDefault()
        photos.add(pasted)
      },
      onDragOver: (event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        setDragging(true)
      },
      onDragLeave: (event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDragging(false)
      },
      onDrop: (event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        photos.add(Array.from(event.dataTransfer.files))
      },
    },
  }
}

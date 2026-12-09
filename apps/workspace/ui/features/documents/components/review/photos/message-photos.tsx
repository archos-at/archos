'use client'

import { useState, type JSX } from 'react'
import { annotationPhotoPath, type AnnotationPhotoView, type PhotoSize } from '@/lib/annotation-photos/wire'
import { PhotoStrip } from './photo-strip'
import { PhotoViewer } from './photo-viewer'

export type PhotoSource = (photo: AnnotationPhotoView, size: PhotoSize) => string

/** The photos a message was sent with. A guest's page passes `sourceOf` for its own photo route. */
export function MessagePhotos({
  documentId,
  photos,
  sourceOf,
  testId = 'review-photos',
}: {
  documentId: string
  photos: readonly AnnotationPhotoView[] | undefined
  sourceOf?: PhotoSource
  testId?: string
}): JSX.Element | null {
  const [open, setOpen] = useState<number | null>(null)
  if (!photos?.length) return null
  const source: PhotoSource = sourceOf ?? ((photo, size) => annotationPhotoPath(documentId, photo.id, size))
  return (
    <>
      <PhotoStrip photos={photos.map((photo) => ({ key: photo.id, src: source(photo, 'thumbnail') }))} onOpen={setOpen} testId={testId} />
      <PhotoViewer sources={photos.map((photo) => source(photo, 'full'))} index={open} onIndexChange={setOpen} />
    </>
  )
}

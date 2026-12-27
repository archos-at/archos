'use client'

import { useState, type JSX } from 'react'
import { annotationPhotoPath, guestPhotoPath, type AnnotationPhotoView, type PhotoSize } from '@/lib/annotation-photos/wire'
import { useGuestAccess } from '../guests/guest-access'
import { PhotoStrip } from './photo-strip'
import { PhotoViewer } from './photo-viewer'

/** The photos a message was sent with. */
export function MessagePhotos({
  documentId,
  photos,
  testId = 'review-photos',
}: {
  documentId: string
  photos: readonly AnnotationPhotoView[] | undefined
  testId?: string
}): JSX.Element | null {
  const [open, setOpen] = useState<number | null>(null)
  const guest = useGuestAccess()
  if (!photos?.length) return null
  const source = (photo: AnnotationPhotoView, size: PhotoSize): string =>
    guest ? guestPhotoPath(photo.id, size) : annotationPhotoPath(documentId, photo.id, size)
  return (
    <>
      <PhotoStrip photos={photos.map((photo) => ({ key: photo.id, src: source(photo, 'thumbnail') }))} onOpen={setOpen} testId={testId} />
      <PhotoViewer sources={photos.map((photo) => source(photo, 'full'))} index={open} onIndexChange={setOpen} />
    </>
  )
}

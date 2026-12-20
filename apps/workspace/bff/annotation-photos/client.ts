import { request, type AnnotationFetch } from '@/lib/annotations/client'
import { annotationPhotoPath, annotationPhotoResponseSchema, annotationPhotosPath, type AnnotationPhotoView } from './wire'

const browserFetch: AnnotationFetch = (path, init) => fetch(path, init)

export interface PhotoUpload {
  photo: Blob
  /** The small copy the thread shows; without it the thread shows the photo itself. */
  thumbnail: Blob | null
}

export function uploadAnnotationPhoto(documentId: string, upload: PhotoUpload, run: AnnotationFetch = browserFetch): Promise<AnnotationPhotoView> {
  const form = new FormData()
  form.append('file', upload.photo, 'photo')
  if (upload.thumbnail) form.append('thumbnail', upload.thumbnail, 'thumbnail')
  return request(run, annotationPhotosPath(documentId), { method: 'POST', body: form }, (value) => annotationPhotoResponseSchema.parse(value).photo)
}

export function deleteAnnotationPhoto(documentId: string, photoId: string, run: AnnotationFetch = browserFetch): Promise<null> {
  return request(run, annotationPhotoPath(documentId, photoId), { method: 'DELETE' }, () => null)
}

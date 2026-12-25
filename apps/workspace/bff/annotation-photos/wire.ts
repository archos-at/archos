import { z } from 'zod'

/** HEIC is not here: the writer's browser converts it to JPEG where it can, and the server refuses it by name (ADR-0213). */
export const ANNOTATION_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type AnnotationPhotoType = (typeof ANNOTATION_PHOTO_TYPES)[number]

export const isAnnotationPhotoType = (value: string | null | undefined): value is AnnotationPhotoType =>
  (ANNOTATION_PHOTO_TYPES as readonly string[]).includes(value ?? '')

export const MAX_ANNOTATION_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_ANNOTATION_THUMBNAIL_BYTES = 256 * 1024
export const MAX_PHOTOS_PER_MESSAGE = 6
/** Photos a person may hold uploaded but not yet sent, per document. */
export const MAX_DRAFT_PHOTOS = 12

export const PHOTO_SIZES = ['thumbnail', 'full'] as const
export type PhotoSize = (typeof PHOTO_SIZES)[number]

export const PHOTO_REFUSALS = [
  'empty',
  'too-large',
  'heic',
  'not-an-image',
  'thumbnail-unusable',
  'malware',
  'unscanned',
  'too-many-drafts',
  'not-your-draft',
] as const
export type PhotoRefusal = (typeof PHOTO_REFUSALS)[number]

export const photoIdsSchema = z
  .array(z.string().guid())
  .max(MAX_PHOTOS_PER_MESSAGE)
  .describe('Photos you uploaded with issue-comment-change `act: photo-add` on this document and have not sent yet; they go with this message.')

export const annotationPhotoViewSchema = z.object({
  id: z.string(),
  addedBy: z.string(),
  addedAt: z.string(),
})
export type AnnotationPhotoView = z.infer<typeof annotationPhotoViewSchema>

export const annotationPhotoResponseSchema = z.object({ photo: annotationPhotoViewSchema })

export const annotationPhotoQuerySchema = z.object({
  size: z.enum(PHOTO_SIZES).optional().describe('`thumbnail` for the small copy, `full` (the default) for the photo itself.'),
})

export const annotationPhotosPath = (documentId: string): string =>
  `/api/documents/${encodeURIComponent(documentId)}/annotations/photos`

const photoPath = (photos: string, photoId: string, size?: PhotoSize): string =>
  `${photos}/${encodeURIComponent(photoId)}${size === 'thumbnail' ? '?size=thumbnail' : ''}`

export const annotationPhotoPath = (documentId: string, photoId: string, size?: PhotoSize): string =>
  photoPath(annotationPhotosPath(documentId), photoId, size)

/** What an `<img>` on a guest's page asks: the page's own fetch table never sees that request. */
export const guestPhotoPath = (photoId: string, size?: PhotoSize): string => photoPath('/api/guest/review/photos', photoId, size)

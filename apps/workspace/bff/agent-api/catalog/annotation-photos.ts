import { z } from 'zod'
import { annotationPhotoQuerySchema, MAX_ANNOTATION_PHOTO_BYTES, MAX_DRAFT_PHOTOS } from '@/lib/annotation-photos/wire'
import type { AgentOperation } from '../operation'
import { uploadBodySchemaWith } from '../upload-wire'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

const photoParams = documentParams.extend({
  photoId: z.string().describe('The photo id, from issue-comment-change `act: photo-add` or an issue’s or reply’s `photos` in issue-get `view: one`.'),
})

export const annotationPhotoOperations = [
  {
    name: 'annotation-photo-upload',
    domain: 'review',
    summary: 'Add a photo to the annotation or reply you are writing',
    description:
      `Uploads one JPEG, PNG or WebP photo (at most ${MAX_ANNOTATION_PHOTO_BYTES / (1024 * 1024)} MB; HEIC is refused) as your unsent ` +
      `draft on this document, \`{ photo: { id } }\`. Send its id in \`photoIds\` of issue-change \`act: create\` or issue-comment-change \`act: add\`; ` +
      `until then only you see it. At most ${MAX_DRAFT_PHOTOS} unsent photos per document.`,
    method: 'POST',
    path: '/api/documents/[id]/annotations/photos',
    params: documentParams,
    body: uploadBodySchemaWith({}),
    bodyEncoding: 'multipart',
    load: () => import('@/app/api/documents/[id]/annotations/photos/route'),
  },
  {
    name: 'annotation-photo-get',
    domain: 'review',
    summary: 'Read a photo on an annotation or a reply',
    description:
      'The photo’s bytes, or with `size: thumbnail` its small copy. Seen by whoever sees the annotation; an unsent photo only by who added it.',
    method: 'GET',
    path: '/api/documents/[id]/annotations/photos/[photoId]',
    params: photoParams,
    query: annotationPhotoQuerySchema,
    binaryResponse: ['image/jpeg', 'image/png', 'image/webp'],
    load: () => import('@/app/api/documents/[id]/annotations/photos/[photoId]/route'),
  },
  {
    name: 'annotation-photo-delete',
    domain: 'review',
    summary: 'Remove a photo you added',
    description: 'Removes one of your own photos, unsent or already in the thread, for good.',
    method: 'DELETE',
    path: '/api/documents/[id]/annotations/photos/[photoId]',
    params: photoParams,
    destructive: true,
    load: () => import('@/app/api/documents/[id]/annotations/photos/[photoId]/route'),
  },
] as const satisfies readonly AgentOperation[]

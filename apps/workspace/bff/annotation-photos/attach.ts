import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { DbExecutor } from '@/lib/db/executor'
import type { AnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import { forgetBlobs } from '@/lib/files/blobs'
import { REFUSAL_MESSAGES } from './intake'
import { attachDraftPhotos, countOwnDrafts, type AttachPhotos } from './repository'
import type { AnnotationPhotoView } from './wire'

const notYours = () => new UnprocessableError(REFUSAL_MESSAGES['not-your-draft'], { field: 'photoIds', reason: 'not-your-draft' })

/** Checked before the message is written, so a wrong id refuses the message instead of dropping the photo. */
export async function requireOwnDraftPhotos(
  scope: { organizationId: string; documentId: string; addedBy: string },
  photoIds: readonly string[] | undefined
): Promise<string[]> {
  const ids = [...new Set(photoIds ?? [])]
  if (ids.length === 0) return []
  const held = await countOwnDrafts(scope.organizationId, scope.documentId, scope.addedBy, ids)
  if (held !== ids.length) throw notYours()
  return ids
}

/** In the message's own transaction: a photo another request took in between rolls the message back. */
export async function attachOwnDraftPhotos(tx: DbExecutor, input: AttachPhotos): Promise<void> {
  if (input.photoIds.length === 0) return
  if ((await attachDraftPhotos(tx, input)) !== input.photoIds.length) throw notYours()
}

export const photoViewOf = (row: Pick<AnnotationPhotoRow, 'id' | 'addedBy' | 'addedAt'>): AnnotationPhotoView => ({
  id: row.id,
  addedBy: row.addedBy,
  addedAt: row.addedAt.toISOString(),
})

/** The photos of one message: the annotation's own (`replyId` null) or one reply's. */
export function messagePhotos(rows: readonly AnnotationPhotoRow[] | undefined, replyId: string | null): AnnotationPhotoView[] {
  return (rows ?? []).filter((row) => (row.replyId ?? null) === replyId).map(photoViewOf)
}

export async function discardPhotoFiles(rows: readonly Pick<AnnotationPhotoRow, 'organizationId' | 'fileId' | 'thumbnailFileId'>[]): Promise<void> {
  for (const row of rows) {
    const kept = await forgetBlobs(row.organizationId, [row.fileId, ...(row.thumbnailFileId ? [row.thumbnailFileId] : [])])
    if (kept.length > 0) console.error('[annotation photos] the file service did not forget a photo nothing names any more', { fileIds: kept })
  }
}

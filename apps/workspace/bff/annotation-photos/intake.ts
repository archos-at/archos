import { fileTypeFromBuffer } from 'file-type'
import {
  isAnnotationPhotoType,
  MAX_ANNOTATION_PHOTO_BYTES,
  MAX_ANNOTATION_THUMBNAIL_BYTES,
  type AnnotationPhotoType,
  type PhotoRefusal,
} from './wire'

export type Admitted = { ok: true; contentType: AnnotationPhotoType } | { ok: false; reason: PhotoRefusal }

const HEIF = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'])

/** The bytes decide, never the name or the type the browser claims. */
export async function admitPhoto(bytes: Uint8Array): Promise<Admitted> {
  if (bytes.byteLength === 0) return { ok: false, reason: 'empty' }
  if (bytes.byteLength > MAX_ANNOTATION_PHOTO_BYTES) return { ok: false, reason: 'too-large' }
  const sniffed = (await fileTypeFromBuffer(bytes))?.mime
  if (sniffed && HEIF.has(sniffed)) return { ok: false, reason: 'heic' }
  if (!isAnnotationPhotoType(sniffed)) return { ok: false, reason: 'not-an-image' }
  return { ok: true, contentType: sniffed }
}

export async function admitThumbnail(bytes: Uint8Array): Promise<Admitted> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ANNOTATION_THUMBNAIL_BYTES) return { ok: false, reason: 'thumbnail-unusable' }
  const sniffed = (await fileTypeFromBuffer(bytes))?.mime
  return isAnnotationPhotoType(sniffed) ? { ok: true, contentType: sniffed } : { ok: false, reason: 'thumbnail-unusable' }
}

export const REFUSAL_MESSAGES: Record<PhotoRefusal, string> = {
  empty: 'The photo is empty.',
  'too-large': `A photo can be at most ${MAX_ANNOTATION_PHOTO_BYTES / (1024 * 1024)} MB.`,
  heic: 'A HEIC photo cannot be added here. Export it as JPEG, or add it from a browser that converts it.',
  'not-an-image': 'A photo must be a JPEG, PNG or WebP image.',
  'thumbnail-unusable': `The small copy must be a JPEG, PNG or WebP image of at most ${MAX_ANNOTATION_THUMBNAIL_BYTES / 1024} KB.`,
  malware: 'The photo was refused: the malware scan found something in it.',
  unscanned: 'The photo could not be checked for malware just now, so it was not added. Try again later.',
  'too-many-drafts': 'Send or remove the photos you already added before adding more.',
  'not-your-draft': 'A photo in this message is not one you added to this document, or it was sent already.',
}

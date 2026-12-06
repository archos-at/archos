import {
  ANNOTATION_PHOTO_TYPES,
  isAnnotationPhotoType,
  MAX_ANNOTATION_PHOTO_BYTES,
  MAX_ANNOTATION_THUMBNAIL_BYTES,
  type PhotoRefusal,
} from '@/lib/annotation-photos/wire'
import { heicToJpeg, isHeic } from './site-photo'

export const PHOTO_ACCEPT = [...ANNOTATION_PHOTO_TYPES, 'image/heic', 'image/heif'].join(',')

const PHOTO_EDGE_PX = 4096
const THUMBNAIL_EDGE_PX = 480

/** The pictures among what was picked, pasted or dropped. */
export function photoFilesOf(files: Iterable<File>): File[] {
  return [...files].filter((file) => file.type.startsWith('image/') || isHeic(file))
}

export function fitWithin(width: number, height: number, edge: number): { width: number; height: number } {
  const scale = Math.min(1, edge / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export type Reencode = (source: Blob, edge: number, quality: number) => Promise<Blob | null>

const reencodeAsJpeg: Reencode = async (source, edge, quality) => {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(source)
    const size = fitWithin(bitmap.width, bitmap.height, edge)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    bitmap.close()
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  } catch {
    return null
  }
}

export type PreparedPhoto =
  | { ok: true; photo: Blob; thumbnail: Blob | null }
  | { ok: false; reason: Extract<PhotoRefusal, 'heic' | 'not-an-image' | 'too-large'> }

/** A HEIC photo becomes a JPEG and a photo over the limit a smaller one, here, where the browser can; the server only checks. */
export async function preparePhoto(
  file: File,
  { reencode = reencodeAsJpeg, convertHeic = heicToJpeg }: { reencode?: Reencode; convertHeic?: typeof heicToJpeg } = {}
): Promise<PreparedPhoto> {
  let photo: Blob = file
  if (isHeic(file)) {
    const jpeg = await convertHeic(file, file.name.replace(/\.(heic|heif)$/i, '.jpg'))
    if (!jpeg) return { ok: false, reason: 'heic' }
    photo = jpeg
  } else if (!isAnnotationPhotoType(file.type)) {
    return { ok: false, reason: 'not-an-image' }
  }
  if (photo.size > MAX_ANNOTATION_PHOTO_BYTES) {
    const smaller = await reencode(photo, PHOTO_EDGE_PX, 0.85)
    if (!smaller || smaller.size > MAX_ANNOTATION_PHOTO_BYTES) return { ok: false, reason: 'too-large' }
    photo = smaller
  }
  const thumbnail = await reencode(photo, THUMBNAIL_EDGE_PX, 0.8)
  return { ok: true, photo, thumbnail: thumbnail && thumbnail.size <= MAX_ANNOTATION_THUMBNAIL_BYTES ? thumbnail : null }
}

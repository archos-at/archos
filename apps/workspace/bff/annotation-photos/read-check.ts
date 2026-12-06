import { SHARED_WITH_ALL } from '@/lib/annotations/item-facts'

export type PhotoReader = { kind: 'office'; userId: string } | { kind: 'guest'; guestId: string }

export interface PhotoFacts {
  addedBy: string
  /** The annotation's `shared_with`; null while the photo is a draft nobody sent yet. */
  sharedWith: readonly string[] | null
}

/** A photo is seen by exactly who sees its annotation; a draft only by whoever added it. */
export function mayReadAnnotationPhoto(reader: PhotoReader, photo: PhotoFacts): boolean {
  const me = reader.kind === 'office' ? reader.userId : reader.guestId
  if (photo.sharedWith === null) return photo.addedBy === me
  if (reader.kind === 'office') return true
  return photo.sharedWith.includes(reader.guestId) || photo.sharedWith.includes(SHARED_WITH_ALL)
}

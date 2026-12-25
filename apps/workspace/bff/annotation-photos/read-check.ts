import { guestSight, type SightFacts } from '@/lib/guest-review/visibility'

export type PhotoReader = { kind: 'office'; userId: string } | { kind: 'guest'; guestId: string }

export interface PhotoFacts {
  addedBy: string
  /** The annotation the photo was sent with; null while the photo is a draft nobody sent yet. */
  item: SightFacts | null
}

/** A photo is seen by exactly who sees its annotation; a draft only by whoever added it. */
export function mayReadAnnotationPhoto(reader: PhotoReader, photo: PhotoFacts): boolean {
  const me = reader.kind === 'office' ? reader.userId : reader.guestId
  if (photo.item === null) return photo.addedBy === me
  if (reader.kind === 'office') return true
  return guestSight(photo.item, reader.guestId) === 'item'
}

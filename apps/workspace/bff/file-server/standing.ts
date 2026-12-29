import type { Document } from '@/lib/db/schema/documents'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { contentHashOf } from '@/lib/storage/admission'
import type { ServerStanding } from './wire'

/** What a document held, oldest first. */
export type Held = Pick<DocumentVersion, 'documentId' | 'contentHash' | 'fileSize' | 'createdAt' | 'publishedAt'>

export interface Compared {
  kept: Pick<FileServerKeptFile, 'size' | 'modifiedAt' | 'sha256'>
  document: Pick<Document, 'contentHash'>
  held: readonly Held[]
}

export interface There {
  size: number
  modified: Date
  sha256: string | null
}

/** As far as a listing tells: the bytes may differ behind the same size and date, and be the same behind another date. */
export const isAsKept = ({ size, modifiedAt }: Pick<FileServerKeptFile, 'size' | 'modifiedAt'>, there: { size?: number; modified?: Date | string }): boolean =>
  there.size === size && new Date(there.modified ?? NaN).getTime() === modifiedAt.getTime()

const cameAt = ({ createdAt, publishedAt }: Held): number => Math.max(createdAt.getTime(), publishedAt?.getTime() ?? 0)

/** Null where nothing is certain. Without a fingerprint only a size the document never had says that the content is another. */
export function stateOf({ kept, document: { contentHash: own }, held }: Compared, there: There): Exclude<ServerStanding['state'], 'gone'> | null {
  if (own === null) return null
  const sha256 = there.sha256 ?? (isAsKept(kept, there) ? kept.sha256 : null)
  if (sha256 === null && [kept.size, ...held.map(({ fileSize }) => fileSize)].some((size) => size === null || size === there.size)) return null
  const lies = sha256 && contentHashOf(sha256)
  if (lies === own) return 'same'
  const copied = contentHashOf(kept.sha256)
  const lastHeld = lies === null ? -1 : held.findLastIndex(({ contentHash }) => contentHash === lies)
  if (lastHeld >= 0) return own !== copied && held.findIndex(({ contentHash }) => contentHash === own) > lastHeld ? 'behind' : 'differs'
  if (lies === copied) return 'differs'
  const since = own === copied ? [kept.modifiedAt.getTime()] : held.filter(({ contentHash }) => contentHash === own).map(cameAt)
  return since.length > 0 && there.modified.getTime() > Math.max(kept.modifiedAt.getTime(), ...since) ? 'newer' : 'differs'
}

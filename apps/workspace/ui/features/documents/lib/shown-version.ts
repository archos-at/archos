import type { FileItem } from '../file-types'

/** Which bytes a view of the document draws: a new version of it is a new key, so a view held open loads it afresh (#2183). */
export const shownVersionKey = (file: Pick<FileItem, 'id' | 'contentHash'>): string => `${file.id}@${file.contentHash ?? ''}`

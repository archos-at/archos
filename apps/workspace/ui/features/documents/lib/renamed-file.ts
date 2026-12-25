import type { FileItem } from '../file-types'

/** What an open file shows right after a rename: the note about its old name ends with that name. */
export const renamedTo = (displayName: string | null, facts: FileItem['revisionFacts']): Partial<FileItem> => ({
  displayName,
  ...(facts && { revisionFacts: { ...facts, fileNameSaysIndex: undefined } }),
})

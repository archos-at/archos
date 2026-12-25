import { renameDecisionFolderSchema, type DecisionFolder } from '@/lib/project-decisions/wire'

/** What still counts in it. A folder with nothing but the past is found by searching, not by leafing through. */
export const sizeOf = ({ holds, unconfirmed, open }: DecisionFolder): number => holds + unconfirmed + open

/** Whoever opens one of these came for the past, so it is there. */
export const holdsOnlyPast = (folder: DecisionFolder): boolean => sizeOf(folder) === 0 && folder.replaced + folder.outdated > 0

export const emptyFolder = (name: string): DecisionFolder => ({ name, holds: 0, unconfirmed: 0, open: 0, replaced: 0, outdated: 0 })

export const isFolderName = (name: string): boolean => renameDecisionFolderSchema.safeParse({ from: null, to: name }).success

export const isFolderChoice = (folder: string | null): boolean => folder === null || folder.trim() === '' || isFolderName(folder)

import type { ServerEntry } from '@/adapters/api/file-server-client'
import type { PreviewSteps } from '@/features/documents'
import { isPagePicture, storedContentType } from '@/lib/documents/preview-types'
import { lastStep } from './address'

export const isPicture = (path: string): boolean => isPagePicture(storedContentType({ name: lastStep(path), type: '' }))

/** Whether a file opens here. Any other is for the program it was made with, so it downloads. */
export const opensHere = (path: string): boolean => /\.pdf$/i.test(path) || isPicture(path)

/** Whether its words can be read here before it is copied or downloaded. */
export const readsHere = (path: string): boolean => /\.(?:docx?|docm|odt|rtf|txt|md|msg|eml|xlsx?|xlsm|ods|csv|pptx?)$/i.test(path)

/** The files before and after one that opens here, in the order of the list. */
export function stepsAround(path: string, entries: readonly ServerEntry[], complete: boolean, open: (path: string) => void): PreviewSteps | null {
  const paths = entries.filter((entry) => entry.kind === 'file' && opensHere(entry.path)).map((entry) => entry.path)
  const at = paths.indexOf(path)
  if (at === -1) return null
  const to = (other: string | undefined): (() => void) | undefined => (other === undefined ? undefined : () => open(other))
  return { position: at + 1, total: complete ? paths.length : null, previous: to(paths[at - 1]), next: to(paths[at + 1]) }
}

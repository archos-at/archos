import { isMailArchive } from '@/features/documents/lib/mail-archive'
import { isZipArchive } from '@/features/documents/lib/zip-types'
import type { UploadRefusal } from '@/features/documents/validation'
import { isDrawingOriginal, isFiledUnread, uploadExtensionOf } from '@/shared/config/file-upload'
import { chosenFiles, type ChosenTree, type ExcludedFolders, type ScreeningPreview } from './folder-tree'

const MAILS = new Set(['.eml', '.msg'])

export interface ChoiceOutcome {
  uploading: number
  size: number
  staying: number
  held: number
  refused: number
  /** Files that go up and are kept, though no text is read from them. */
  unread: { mails: number; drawings: number; others: number }
}

export function choiceOutcome(
  tree: ChosenTree,
  excluded: ExcludedFolders,
  preview: ScreeningPreview | null,
  refusalOf: (file: File) => UploadRefusal | null
): ChoiceOutcome {
  const held = new Set(preview?.held.map((entry) => entry.file))
  const outcome: ChoiceOutcome = {
    uploading: 0,
    size: 0,
    staying: 0,
    held: held.size,
    refused: 0,
    unread: { mails: 0, drawings: 0, others: 0 },
  }
  for (const { file } of chosenFiles(tree, excluded)) {
    if (held.has(file)) continue
    if (!isZipArchive(file) && (isMailArchive(file) || refusalOf(file) !== null)) {
      outcome.refused += 1
      continue
    }
    outcome.uploading += 1
    outcome.size += file.size
    if (!isFiledUnread(file.name)) continue
    outcome.unread[MAILS.has(uploadExtensionOf(file.name)) ? 'mails' : isDrawingOriginal(file.name) ? 'drawings' : 'others'] += 1
  }
  outcome.staying = tree.root.fileCount - outcome.uploading
  return outcome
}

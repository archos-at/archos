import { composeDocumentName, documentDisplayName, MAX_DOCUMENT_NAME_LENGTH, splitDocumentName } from '@/lib/documents/display-name'
import { FOLDER_NAME_MAX_LENGTH, folderMatchKey } from '@/lib/projects/folders'

const NUMBERED_FOLDER = /^(.*\S) ([1-9]\d{0,2})$/

export function copyNameOf(
  document: { filename: string; displayName: string | null },
  duplicate: boolean,
  copyWord: string
): string {
  const name = composeDocumentName(documentDisplayName(document), document.filename)
  if (!duplicate) return name
  const { stem, extension } = splitDocumentName(name)
  const suffix = ` (${copyWord})${extension}`
  return `${stem.slice(0, Math.max(1, MAX_DOCUMENT_NAME_LENGTH - suffix.length))}${suffix}`
}

export function copyFolderNameOf(name: string, duplicate: boolean, copyWord: string): string {
  if (!duplicate) return name
  const suffix = ` (${copyWord})`
  return `${name.slice(0, Math.max(1, FOLDER_NAME_MAX_LENGTH - suffix.length))}${suffix}`
}

export function nextFreeFolderName(name: string, takenKeys: ReadonlySet<string>): string {
  const numbered = NUMBERED_FOLDER.exec(name)
  const stem = numbered ? numbered[1] : name
  for (let number = numbered ? Number(numbered[2]) + 1 : 2; ; number += 1) {
    const tail = ` ${number}`
    const candidate = `${stem.slice(0, Math.max(1, FOLDER_NAME_MAX_LENGTH - tail.length)).trimEnd()}${tail}`
    if (!takenKeys.has(folderMatchKey(candidate))) return candidate
  }
}

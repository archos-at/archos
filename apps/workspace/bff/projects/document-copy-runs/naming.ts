import { composeDocumentName, documentDisplayName, MAX_DOCUMENT_NAME_LENGTH, splitDocumentName } from '@/lib/documents/display-name'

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

export const MAX_DOCUMENT_NAME_LENGTH = 200

export interface NamedDocument {
  filename: string
  displayName?: string | null
  modelCopy?: { name: string } | null
}

/** What somebody renamed it to, else the name of the model it is a copy of, else that of the file. */
export function documentDisplayName(document: NamedDocument): string {
  return document.displayName?.trim() || document.modelCopy?.name || document.filename
}

const MARKDOWN_ENDING = /\.(?:md|markdown)$/i

export const nameWithoutMarkdownEnding = (name: string): string => name.replace(MARKDOWN_ENDING, '') || name

/** What a person reads as the document's name: a page is called what its title says, not how it is stored. */
export const documentTitle = (document: NamedDocument): string => nameWithoutMarkdownEnding(documentDisplayName(document))

export function splitDocumentName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return { stem: name, extension: '' }
  return { stem: name.slice(0, dot), extension: name.slice(dot) }
}

const FILE_ENDING = /\.[a-z][a-z0-9]{1,4}$/i

/** Pages are named without an ending, and a file keeps its own through every rename. */
export const readsAsFileName = (title: string): boolean => FILE_ENDING.test(title)

export type DocumentNameError = 'empty' | 'tooLong' | 'invalidCharacters'

export type DocumentNameResult =
  | { ok: true; value: string }
  | { ok: false; reason: DocumentNameError }

// eslint-disable-next-line no-control-regex -- catching control characters is the point
const INVALID_NAME_CHARACTERS = /[/\\\u0000-\u001f\u007f]/

export function validateDocumentName(input: string): DocumentNameResult {
  const value = input.trim()
  if (value === '') return { ok: false, reason: 'empty' }
  if (value.length > MAX_DOCUMENT_NAME_LENGTH) return { ok: false, reason: 'tooLong' }
  if (INVALID_NAME_CHARACTERS.test(value)) return { ok: false, reason: 'invalidCharacters' }
  return { ok: true, value }
}

export function composeDocumentName(stem: string, originalName: string): string {
  const { extension } = splitDocumentName(originalName)
  const trimmed = stem.trim()
  if (extension === '') return trimmed
  return trimmed.toLowerCase().endsWith(extension.toLowerCase()) ? trimmed : `${trimmed}${extension}`
}

import { isRenditionSource } from '@/lib/documents/preview-types'
import { isTextFileName } from '@/lib/documents/text-file-name'
import { documentFileUrl } from '@/lib/documents/urls'
import { isLawTextUrl } from '@/lib/law-text/hosts'
import type { PageSource } from './cited-documents'

export type CitedViewer =
  | { readonly kind: 'sheets'; readonly src: string; readonly isPicture: boolean; /** A file the server first draws as sheets. */ readonly drawnFrom: string | null }
  | { readonly kind: 'text'; readonly documentId: string | null; readonly fileName: string }
  | { readonly kind: 'law'; readonly url: string }
  | { readonly kind: 'address'; readonly url: string }
  /** A document whose view is only at its own place in the workspace, such as a building model. */
  | { readonly kind: 'place'; readonly href: string }

const SHEETS = /\.pdf$/i
const PICTURES = /\.(?:png|jpe?g|webp)$/i

export const baseFileUrl = (fileName: string): string => `/api/knowledge-base/documents/${encodeURIComponent(fileName)}`

function viewerOfStored(documentId: string, fileName: string, href: string | null): CitedViewer | null {
  const sheets = { kind: 'sheets', src: documentFileUrl(documentId), isPicture: PICTURES.test(fileName), drawnFrom: null } as const
  if (isTextFileName(fileName)) return { kind: 'text', documentId, fileName }
  if (SHEETS.test(fileName) || sheets.isPicture) return sheets
  if (isRenditionSource({ filename: fileName })) return { ...sheets, drawnFrom: documentId }
  return href ? { kind: 'place', href } : null
}

/** What shows a cited source; null where the reader has none, or while nobody knows yet what it is. */
export function viewerOf({ citation, found, isKnown }: PageSource): CitedViewer | null {
  if (!isKnown || found?.standing === 'no-document') return null
  if (citation.url) return { kind: isLawTextUrl(citation.url) ? 'law' : 'address', url: citation.url }
  if (found?.documentId) return viewerOfStored(found.documentId, found.fileName ?? '', found.href)
  const fileName = found ? found.fileName : citation.document
  if (!fileName) return null
  if (isTextFileName(fileName)) return { kind: 'text', documentId: null, fileName }
  return { kind: 'sheets', src: baseFileUrl(fileName), isPicture: false, drawnFrom: null }
}

import { PERSONAL_SHELF_PATH } from '@/components/shell/rail-mode'
import { isMobileLayoutNow } from '@/hooks/use-is-mobile'
import { fetchDocumentRow } from '@/lib/documents/level-client'
import { readDocumentLocus } from './lib/document-locus'
import { openDocumentPeek, type DocumentPeekTarget } from './lib/open-filed-document'
import { useFilePreviewStore } from './stores/file-preview-store'

const PROJECT_FILES = /^\/app\/projects\/([^/]+)\//

const urlOf = (href: string): URL => new URL(href, 'http://in-app.invalid')

export function storedDocumentIn(href: string): DocumentPeekTarget | null {
  const { pathname, searchParams } = urlOf(href)
  const documentId = searchParams.get('doc')
  if (!documentId) return null
  const projectId = PROJECT_FILES.exec(pathname)?.[1] ?? null
  if (projectId) return { documentId, source: 'project', projectId: decodeURIComponent(projectId) }
  return { documentId, source: pathname === PERSONAL_SHELF_PATH ? 'personal' : 'office' }
}

export function linkFromPlace(href: string, here: string): string {
  const link = urlOf(href)
  const place = urlOf(here)
  const folder = place.searchParams.get('folder')
  if (!folder || link.pathname !== place.pathname || link.searchParams.has('folder')) return href
  link.searchParams.set('folder', folder)
  return `${link.pathname}${link.search}${link.hash}`
}

let opened = 0

/** Opens the document an in-app link names beside what is on screen, over it on a phone, at the place the link carries. False when there is none to open. */
export async function openLinkedDocument(href: string): Promise<boolean> {
  const target = storedDocumentIn(href)
  if (!target || !(await openDocumentPeek(isMobileLayoutNow() ? { ...target, presentation: 'modal' } : target))) return false
  const { page, highlight } = readDocumentLocus(urlOf(href).searchParams, target.documentId)
  if (page === null && highlight === null) return true
  opened += 1
  useFilePreviewStore.getState().setViewerTarget({ fileId: target.documentId, page, passage: highlight, regions: null, key: `link:${opened}` })
  return true
}

export type OpenedInPlace = 'shown' | 'gone' | 'elsewhere'

export async function openInPlace(href: string): Promise<OpenedInPlace> {
  if (await openLinkedDocument(href)) return 'shown'
  const documentId = storedDocumentIn(href)?.documentId
  if (!documentId) return 'elsewhere'
  return fetchDocumentRow(documentId).then(
    (row) => (row ? 'elsewhere' : 'gone'),
    () => 'elsewhere'
  )
}

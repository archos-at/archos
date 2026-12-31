import { openBeside } from '@/components/shell/inside-program'
import { PERSONAL_SHELF_PATH } from '@/components/shell/rail-mode'
import type { DocumentScope } from '../components/document-actions/document-scope'

export interface ExplorerPlace {
  folderId?: string | null
  documentId?: string
}

export function documentPageHref({
  scope,
  projectId,
  folderId,
  documentId,
}: {
  scope: DocumentScope
  projectId?: string | null
  folderId?: string | null
  documentId: string
}): string | null {
  const base =
    scope === 'officeShelf'
      ? '/app/office-shelf'
      : scope === 'personal'
        ? PERSONAL_SHELF_PATH
        : projectId
          ? `/app/projects/${encodeURIComponent(projectId)}/files`
          : null
  if (!base) return null
  const params = new URLSearchParams()
  if (folderId) params.set('folder', folderId)
  params.set('doc', documentId)
  return `${base}?${params.toString()}`
}

export function explorerLink(pageHref: string, { folderId, documentId }: ExplorerPlace): string {
  const url = new URL(pageHref)
  url.search = ''
  if (folderId) url.searchParams.set('folder', folderId)
  if (documentId) url.searchParams.set('doc', documentId)
  return url.toString()
}

export function openExplorerTab(place: ExplorerPlace): void {
  openBeside(explorerLink(window.location.href, place))
}

export function copyExplorerLink(place: ExplorerPlace): Promise<void> {
  const write = navigator.clipboard?.writeText(explorerLink(window.location.href, place))
  return write ?? Promise.reject(new Error('Clipboard unavailable'))
}

export function opensInNewTabOnMiddleClick(place: ExplorerPlace): (event: { button: number; preventDefault: () => void }) => void {
  return (event) => {
    if (event.button !== 1) return
    event.preventDefault()
    openExplorerTab(place)
  }
}

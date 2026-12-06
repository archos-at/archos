export interface ExplorerPlace {
  folderId?: string | null
  documentId?: string
}

export function explorerLink(pageHref: string, { folderId, documentId }: ExplorerPlace): string {
  const url = new URL(pageHref)
  url.search = ''
  if (folderId) url.searchParams.set('folder', folderId)
  if (documentId) url.searchParams.set('doc', documentId)
  return url.toString()
}

export function openExplorerTab(place: ExplorerPlace): void {
  window.open(explorerLink(window.location.href, place), '_blank', 'noopener')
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

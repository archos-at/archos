'use client'

import type { NewPage } from '@/hooks/use-new-page-offer'
import { PAGE_CONTENT_TYPE, PAGE_EXTENSION } from '@/lib/pages/page-document'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'
import type { FileItem } from '../file-types'
import { toFileItem } from '../lib/file-item'
import type { FileShelf } from '../lib/file-shelf'
import { shelfFactsOf } from '../pages/lib/page-place'
import type { FileWorkspaceListing } from './use-file-workspace-listing'
import { useNewPage } from './use-new-page'

export const pageShelfOf = ({ source, projectId }: Pick<FileShelf, 'source' | 'projectId'>): Pick<CreatePageRequest, 'scope' | 'projectId'> =>
  source === 'project' && projectId ? { projectId } : { scope: source === 'personal' ? 'personal' : 'office_shelf' }

const listedAs = (page: PageView): FileItem => {
  const pageFacts = shelfFactsOf(page)
  const displayName = `${page.title}${PAGE_EXTENSION}`
  return toFileItem({
    id: page.id,
    filename: page.filename,
    displayName: displayName === page.filename ? null : displayName,
    fileSize: null,
    contentType: PAGE_CONTENT_TYPE,
    status: null,
    folderId: page.folderId,
    createdAt: pageFacts.editedAt,
    editedAt: pageFacts.editedAt,
    authoredBy: 'user',
    pageFacts,
  })
}

/** Makes a page on the shelf on screen, and opens one before the listing has heard of it. */
export function useFileWorkspaceNewPage({
  shelf,
  state,
  open,
}: {
  shelf: FileShelf
  state: Pick<FileWorkspaceListing, 'selectedFolderId' | 'linked' | 'listNew' | 'reloadQuietly'>
  open: (file: FileItem) => void
}): { newPage: NewPage; openPage: (page: PageView) => void } {
  const { selectedFolderId, linked, listNew, reloadQuietly } = state
  const list = (page: PageView): FileItem => {
    const file = listedAs(page)
    listNew(file)
    reloadQuietly()
    return file
  }
  const openPage = (page: PageView): void => {
    const file = list(page)
    linked.setFiles((held) => [...held.filter((other) => other.id !== file.id), file])
    open(file)
  }
  const newPage = useNewPage({ shelf: pageShelfOf(shelf), folderId: selectedFolderId, onCreated: openPage, onKept: list })
  return { newPage, openPage }
}

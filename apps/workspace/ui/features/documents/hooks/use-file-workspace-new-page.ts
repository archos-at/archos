'use client'

import type { NewPage } from '@/hooks/use-new-page-offer'
import { PAGE_CONTENT_TYPE } from '@/lib/pages/page-document'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'
import type { FileItem } from '../file-types'
import { toFileItem } from '../lib/file-item'
import type { FileShelf } from '../lib/file-shelf'
import type { FileWorkspaceListing } from './use-file-workspace-listing'
import { useNewPage } from './use-new-page'

export const pageShelfOf = ({ source, projectId }: Pick<FileShelf, 'source' | 'projectId'>): Pick<CreatePageRequest, 'scope' | 'projectId'> =>
  source === 'project' && projectId ? { projectId } : { scope: source === 'personal' ? 'personal' : 'office_shelf' }

const listedAs = (page: PageView): FileItem =>
  toFileItem({
    id: page.id,
    filename: page.filename,
    fileSize: null,
    contentType: PAGE_CONTENT_TYPE,
    status: null,
    folderId: page.folderId,
    createdAt: page.editedAt ?? new Date().toISOString(),
    authoredBy: 'user',
    pageFacts: { parentId: page.parent?.id ?? null, icon: page.icon, editedAt: page.editedAt ?? new Date().toISOString(), editedBy: page.editedBy },
  })

/** Makes a page on the shelf on screen, and opens one before the listing has heard of it. */
export function useFileWorkspaceNewPage({
  shelf,
  state,
  open,
}: {
  shelf: FileShelf
  state: Pick<FileWorkspaceListing, 'selectedFolderId' | 'linked' | 'reloadQuietly'>
  open: (file: FileItem) => void
}): { newPage: NewPage; openPage: (page: PageView) => void } {
  const { selectedFolderId, linked, reloadQuietly } = state
  const openPage = (page: PageView): void => {
    const file = listedAs(page)
    linked.setFiles((held) => [...held.filter((other) => other.id !== file.id), file])
    open(file)
    reloadQuietly()
  }
  const newPage = useNewPage({ shelf: pageShelfOf(shelf), folderId: selectedFolderId, onCreated: openPage })
  return { newPage, openPage }
}

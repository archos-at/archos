'use client'

import { memo, type ReactNode } from 'react'
import type { FolderItem } from '../file-types'
import type { DropDocuments, FileDropAim } from '../hooks/use-document-drag'
import type { FolderDropRules } from '../hooks/use-folder-drop-rules'
import type { FolderNavigation } from '../lib/file-browser-contract'
import type { KnowledgeTally } from '../lib/folder-knowledge'
import type { SelectionKey } from '../lib/selection-key'
import { FolderNavMenu } from './folder-nav-menu'
import { FolderCard, type DropFilesInFolder } from './folder-navigation'
import { FolderActionsTrigger } from './folder-object-menu'
import { FolderRow } from './folder-table-row'

export interface LevelFolderProps extends FolderDropRules {
  folder: FolderItem
  asRow: boolean
  where?: string
  itemCount: number | undefined
  lastModified: string | null
  knowledge?: KnowledgeTally
  folderNav: FolderNavigation
  onOpen: (folderId: string) => void
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  editing: boolean
  onEditFolder: (folderId: string | null) => void
  onNewInside: (folderId: string) => void
  /** For a card. A row reads it from the list, so that its menus are not drawn again. */
  picking: boolean
  checked: boolean
  onToggle: (key: SelectionKey) => void
}

export const LevelFolder = memo(function LevelFolder({
  folder,
  asRow,
  folderNav,
  onOpen,
  onDropFolder,
  canMoveFolderTo,
  onEditFolder,
  onNewInside,
  picking,
  checked,
  onToggle,
  ...shown
}: LevelFolderProps): ReactNode {
  const props = {
    ...shown,
    folder,
    onOpen,
    onDropFolder,
    onRenameFolder: folderNav.onRenameFolder,
    onDeleteFolder: folderNav.onDeleteFolder,
    actions: <FolderActionsTrigger />,
    onEditingChange: (next: boolean) => onEditFolder(next ? folder.id : null),
    readOnly: folder.access === 'read',
    selection: asRow || picking ? { checked, onToggle } : undefined,
  }
  return (
    <FolderNavMenu
      folder={folder}
      folderNav={folderNav}
      canMoveFolderTo={canMoveFolderTo}
      onMoveFolder={onDropFolder}
      onOpen={() => onOpen(folder.id)}
      onNewInside={() => onNewInside(folder.id)}
      onRename={() => onEditFolder(folder.id)}
      asChild={asRow}
    >
      {asRow ? <FolderRow {...props} /> : <FolderCard {...props} />}
    </FolderNavMenu>
  )
})

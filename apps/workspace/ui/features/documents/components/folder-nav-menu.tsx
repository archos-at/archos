'use client'

import type { ReactNode } from 'react'
import type { FolderItem } from '../file-types'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { FolderObjectMenu } from './folder-object-menu'

export interface FolderNavMenuProps {
  folder: FolderItem
  folderNav: FolderNavigation
  canMoveFolderTo: (draggedId: string, targetId: string | null) => boolean
  onMoveFolder?: (draggedFolderId: string, parentId: string | null) => void
  onOpen: () => void
  onNewInside: () => void
  onRename: () => void
  asChild?: boolean
  children: ReactNode
}

export function FolderNavMenu({
  folder,
  folderNav,
  canMoveFolderTo,
  onMoveFolder,
  onOpen,
  onNewInside,
  onRename,
  asChild = false,
  children,
}: FolderNavMenuProps): ReactNode {
  const { onDescribeFolder, onEditFolderAccess, onCopyFolder } = folderNav
  return (
    <FolderObjectMenu
      folder={folder}
      folders={folderNav.folders}
      canAcceptMove={(target) => canMoveFolderTo(folder.id, target)}
      onOpen={onOpen}
      onNewInside={onNewInside}
      onRename={onRename}
      onDescribe={onDescribeFolder && folder.access !== 'read' ? () => onDescribeFolder(folder.id) : undefined}
      onMove={onMoveFolder ? (parentId) => void onMoveFolder(folder.id, parentId) : undefined}
      onAccess={onEditFolderAccess ? () => onEditFolderAccess(folder.id) : undefined}
      onDelete={() => void folderNav.onDeleteFolder(folder.id)}
      onCopy={onCopyFolder ? (parentId, parentName, place) => onCopyFolder(folder.id, parentId, parentName, place) : undefined}
      readOnly={folderNav.readOnly === true || folder.access === 'read'}
      asChild={asChild}
    >
      {children}
    </FolderObjectMenu>
  )
}

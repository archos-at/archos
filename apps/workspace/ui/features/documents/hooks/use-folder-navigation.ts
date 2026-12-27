'use client'

import { useMemo } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import type { CopyPlace } from '../lib/copy-shelf'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { folderKey } from '../lib/selection-key'
import type { CopyItems } from './use-copy-run'
import type { DropDocuments } from './use-document-drag'
import type { DropInfo } from './use-file-drag-drop'
import type { useFolderAccess } from './use-folder-access'
import type { useFolderTree } from './use-folder-tree'

interface FolderNavigationOptions {
  tree: ReturnType<typeof useFolderTree>
  accessNav: ReturnType<typeof useFolderAccess>['folderNav']
  currentFolderId: string | null
  canManage: boolean
  movesPages: boolean
  selectFolder: (folderId: string | null) => void
  describeFolder: (folderId: string) => void
  copyItems: CopyItems
  dropDocuments: DropDocuments
  dropFiles: (files: File[], info: DropInfo, folderId: string | null) => void
}

/** What a level's folders can do, unchanged until the folders change, so a press elsewhere does not draw them again. */
export function useFolderNavigation(options: FolderNavigationOptions) {
  const { tree, accessNav, currentFolderId, canManage, describeFolder } = options
  const { folders, error: foldersFailed } = tree
  const navigate = useStableCallback(options.selectFolder)
  const create = useStableCallback(tree.create)
  const rename = useStableCallback((folderId: string, name: string) => tree.rename(folderId, name))
  const remove = useStableCallback(tree.remove)
  const copy = useStableCallback((folderId: string, parentId: string | null, parentName?: string, place?: CopyPlace) => {
    void options.copyItems([folderKey(folderId)], parentId, parentName, place)
  })
  const folderNav = useMemo<FolderNavigation | undefined>(
    () =>
      foldersFailed
        ? undefined
        : {
            folders,
            currentFolderId,
            onNavigate: navigate,
            onCreateFolder: create,
            onRenameFolder: rename,
            onDeleteFolder: remove,
            readOnly: !canManage,
            onDescribeFolder: canManage ? describeFolder : undefined,
            onCopyFolder: copy,
            ...accessNav,
          },
    [foldersFailed, folders, currentFolderId, navigate, create, rename, remove, canManage, describeFolder, copy, accessNav]
  )
  const onDropDocument = useStableCallback(options.dropDocuments)
  const onDropFolder = useStableCallback((draggedFolderId: string, parentId: string | null) => void tree.move(draggedFolderId, parentId))
  const onDropFiles = useStableCallback(options.dropFiles)
  return {
    folderNav,
    drops: {
      onDropDocument: options.movesPages ? onDropDocument : undefined,
      onDropFolder: canManage ? onDropFolder : undefined,
      onDropFiles: canManage ? onDropFiles : undefined,
    },
  }
}

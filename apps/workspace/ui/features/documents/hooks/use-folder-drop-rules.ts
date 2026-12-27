'use client'

import { useCallback } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { mayWriteAt, type FolderNavigation } from '../lib/file-browser-contract'
import { canAcceptFolderDrop } from '../lib/folder-nesting'

export interface FolderDropRules {
  canAcceptFolder: (draggedId: string, targetId: string | null) => boolean | string
  canMoveFolderTo: (draggedId: string, targetId: string | null) => boolean
}

export function useFolderDropRules(folderNav: FolderNavigation | undefined): FolderDropRules {
  const t = useTranslations(filesCopy)
  const canAcceptFolder = useCallback(
    (draggedId: string, targetId: string | null): boolean | string => {
      if (!canAcceptFolderDrop(folderNav, draggedId, targetId)) return false
      const all = folderNav?.folders ?? []
      const dragged = all.find((folder) => folder.id === draggedId)
      const clash = dragged && all.some((folder) => folder.parentId === targetId && folder.id !== draggedId && folder.name === dragged.name)
      if (!dragged || !clash) return true
      const parent = (targetId && all.find((folder) => folder.id === targetId)?.name) || t('folders.allFiles')
      return t('folders.nameTaken', { name: dragged.name, parent })
    },
    [folderNav, t]
  )
  const canMoveFolderTo = useCallback(
    (draggedId: string, targetId: string | null) => canAcceptFolder(draggedId, targetId) === true && mayWriteAt(folderNav, targetId),
    [canAcceptFolder, folderNav]
  )
  return { canAcceptFolder, canMoveFolderTo }
}

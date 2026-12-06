'use client'

import { useCallback, useMemo } from 'react'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import type { FileItem } from '../file-types'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { folderPathLabel, type PathFolder } from '../lib/folder-path-label'

export interface FilePlace {
  of: (folderId: string | null | undefined) => string
  open?: (file: FileItem) => void
}

export function useFilePlace(
  folderNav: Pick<FolderNavigation, 'folders'> | undefined,
  onShowInFolder: ((file: FileItem) => void) | undefined
): FilePlace | undefined {
  const nav = useTranslations(navCopy)
  const folders = folderNav?.folders
  const byId = useMemo(() => new Map<string, PathFolder>((folders ?? []).map((folder) => [folder.id, folder])), [folders])
  const of = useCallback(
    (folderId: string | null | undefined) => {
      const folder = folderId ? byId.get(folderId) : undefined
      return folder ? folderPathLabel(folder, byId) : nav('sections.files')
    },
    [byId, nav]
  )
  return useMemo(() => (folders ? { of, open: onShowInFolder } : undefined), [folders, of, onShowInFolder])
}

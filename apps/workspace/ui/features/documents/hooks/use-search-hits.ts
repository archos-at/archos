'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { tagLabel } from '@/lib/documents/tag-vocabulary'
import type { FileItem, FolderItem } from '../file-types'
import { fileMatchesQuery } from '../lib/file-query-match'
import { foldersMatching } from '../lib/folder-query-match'
import { sortFiles, sortFolders, type FileSort } from '../lib/file-sort'
import { withoutOlderRevisions } from '../lib/revision-chain'
import { documentKey, folderKey, type SelectionKey } from '../lib/selection-key'

export interface SearchHits {
  searching: boolean
  files: FileItem[]
  folders: FolderItem[]
  keys: SelectionKey[]
}

export interface SearchHitsInput {
  query: string
  files: readonly FileItem[]
  searchFiles?: readonly FileItem[]
  folders: readonly FolderItem[] | undefined
  searchFolderId: string | null
  sort: FileSort
  showOlderRevisions: boolean
}

export function useNothingLoadedMatches({ query, files, searchFiles, folders, searchFolderId }: Omit<SearchHitsInput, 'sort' | 'showOlderRevisions'>): boolean {
  const t = useTranslations(filesCopy)
  const q = query.trim().toLowerCase()
  return useMemo(
    () =>
      q !== '' &&
      !(searchFiles ?? files).some((file) => fileMatchesQuery(file, q, (tag) => tagLabel(tag, t))) &&
      foldersMatching(folders ?? [], q, searchFolderId).length === 0,
    [q, files, searchFiles, folders, searchFolderId, t]
  )
}

export function useSearchHits({ query, files, searchFiles, folders, searchFolderId, sort, showOlderRevisions }: SearchHitsInput): SearchHits {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const q = query.trim().toLowerCase()
  const hitFiles = useMemo(() => {
    if (!q) return []
    const matches = (searchFiles ?? files).filter((file) => fileMatchesQuery(file, q, (tag) => tagLabel(tag, t)))
    return sortFiles(withoutOlderRevisions(matches, showOlderRevisions), sort, locale)
  }, [q, files, searchFiles, showOlderRevisions, sort, locale, t])
  const hitFolders = useMemo(
    () => (q && folders ? sortFolders(foldersMatching(folders, q, searchFolderId), sort, locale) : []),
    [q, folders, searchFolderId, sort, locale]
  )
  return useMemo(
    () => ({
      searching: q !== '',
      files: hitFiles,
      folders: hitFolders,
      keys: [...hitFolders.map((folder) => folderKey(folder.id)), ...hitFiles.map((file) => documentKey(file.id))],
    }),
    [q, hitFiles, hitFolders]
  )
}

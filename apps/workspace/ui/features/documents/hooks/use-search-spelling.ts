'use client'

import { useMemo } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { tagLabel } from '@/lib/documents/tag-vocabulary'
import { correctedText, initialsOf } from '@/lib/search/spelling'
import type { FileItem, FolderItem } from '../file-types'
import { fileMatchesQuery } from '../lib/file-query-match'
import { foldersMatching } from '../lib/folder-query-match'
import type { SearchHits } from './use-search-hits'

interface SearchSpellingInput {
  hits: SearchHits
  query: string
  files: readonly FileItem[]
  folders: readonly FolderItem[] | undefined
  searchFolderId: string | null
  fromShelf: string | null | undefined
}

const NAME_BREAKS = /[\s_.,;:()/-]+/

export function useSearchSpelling({ hits, query, files, folders, searchFolderId, fromShelf }: SearchSpellingInput): string | null {
  const t = useTranslations(filesCopy)
  const nothing = hits.searching && hits.keys.length === 0
  return useMemo(() => {
    if (!nothing) return null
    if (fromShelf) return fromShelf
    const initials = new Set(initialsOf(query))
    if (initials.size === 0) return null
    const named = [...files.flatMap((file) => [file.filename, file.displayName ?? '']), ...(folders ?? []).map((folder) => folder.name)]
    const words = new Set(named.flatMap((name) => name.split(NAME_BREAKS)).filter((word) => initials.has(word.charAt(0).toLowerCase())))
    const suggestion = correctedText(query, words)
    if (!suggestion) return null
    const found =
      foldersMatching(folders ?? [], suggestion, searchFolderId).length > 0 ||
      files.some((file) => fileMatchesQuery(file, suggestion, (tag) => tagLabel(tag, t)))
    return found ? suggestion : null
  }, [nothing, fromShelf, query, files, folders, searchFolderId, t])
}

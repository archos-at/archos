'use client'

import { useCallback, useDeferredValue, useMemo } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FileItem } from '../file-types'
import { mayChangeFile, type FileShelf } from '../lib/file-shelf'
import { isPageFile } from '../document-kind'
import { documentKey, pickableAt, type SelectionKey } from '../lib/selection-key'
import { changeableKeyTest } from '../lib/changeable-key'
import type { DocumentSelection } from './use-document-selection'
import type { FileWorkspaceChanges } from './use-file-workspace-changes'
import type { FileWorkspaceListing } from './use-file-workspace-listing'
import { useSearchHits } from './use-search-hits'

interface SearchPickingOptions {
  state: FileWorkspaceListing
  changes: FileWorkspaceChanges
  searchFiles: readonly FileItem[]
  levelFiles: readonly FileItem[]
  selection: DocumentSelection
  shelf: Pick<FileShelf, 'source' | 'canManage'>
}

export function useSearchPicking({ state, changes, searchFiles, levelFiles, selection, shelf }: SearchPickingOptions) {
  const { source, canManage } = shelf
  const t = useTranslations(filesCopy)
  const { tree, selectedFolderId, rowSort, filters, files } = state
  const folders = tree.error ? undefined : tree.folders
  const query = useDeferredValue(state.search.query)
  const hits = useSearchHits({
    query,
    files: levelFiles,
    searchFiles,
    folders,
    searchFolderId: state.searchFolderId,
    sort: rowSort,
    showOlderRevisions: filters.showOlderRevisions,
  })
  const searching = hits.searching && !state.search.semantic.active
  const levelKeys = useMemo(() => pickableAt(folders ?? [], selectedFolderId, levelFiles), [folders, selectedFolderId, levelFiles])
  const pickable = searching ? hits.keys : levelKeys

  const { mayWriteAt } = changes.access
  const mayChangeKey = useMemo(
    () =>
      changeableKeyTest(folders ?? [], files, mayWriteAt, {
        changeFolders: canManage,
        changeFile: (file) => mayChangeFile({ source, canManage }, file),
      }),
    [folders, files, mayWriteAt, source, canManage]
  )
  const judgesEach = searching || !canManage

  const changeable = useCallback(
    (keys: readonly SelectionKey[]): SelectionKey[] => {
      if (!judgesEach) return [...keys]
      const kept = keys.filter(mayChangeKey)
      if (kept.length < keys.length) toast.info(t('selection.readOnlyStay', { count: keys.length - kept.length }))
      return kept
    },
    [judgesEach, mayChangeKey, t]
  )
  const { moveItems: runMove, dropInFolder: runDrop, binMany: runBin, writableHere } = changes
  const moveItems = useCallback(
    async (keys: readonly SelectionKey[], folderId: string | null, folderName?: string) => {
      const kept = changeable(keys)
      return kept.length === 0 ? 0 : runMove(kept, folderId, folderName)
    },
    [changeable, runMove]
  )
  const dropInFolder = useCallback(
    async (keys: readonly SelectionKey[], folderId: string | null) => {
      const kept = changeable(keys)
      if (kept.length > 0) await runDrop(kept, folderId)
    },
    [changeable, runDrop]
  )
  const binMany = useCallback(
    async (keys: readonly SelectionKey[]) => {
      const kept = changeable(keys)
      if (kept.length > 0) await runBin(kept)
    },
    [changeable, runBin]
  )

  const asked = selection.selectedKeys.size > 0 ? [...selection.selectedKeys] : pickable
  const mayChange = judgesEach ? asked.some(mayChangeKey) : writableHere
  const pageKeys = useMemo(() => new Set(files.filter(isPageFile).map((file) => documentKey(file.id))), [files])
  const mayWriteFolder = useCallback((folderId: string) => canManage && mayWriteAt(folderId), [canManage, mayWriteAt])
  return {
    searching,
    hitFiles: hits.files,
    pickable,
    mayChange,
    moveItems,
    dropInFolder,
    binMany,
    pagesOnly: asked.length > 0 && asked.every((key) => pageKeys.has(key)),
    mayWriteFolder: searching ? undefined : mayWriteFolder,
  }
}

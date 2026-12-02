'use client'

import { toast } from 'sonner'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, FolderInput, X } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { DocumentSelectionMenuContext, type DocumentSelectionMenu } from './document-actions'
import { FolderPickerSheet } from './folder-picker-sheet'
import { useSelectionDelete } from './selection-delete'
import type { DocumentScope } from './document-actions/document-scope'
import { DocumentDragGroupContext, type DocumentDragGroup } from '../hooks/use-document-drag'
import type { DocumentSelection } from '../hooks/use-document-selection'
import { documentIdsOf, folderIdsOf, type SelectionKey } from '../lib/selection-key'

type Destinations = Parameters<typeof FolderPickerSheet>[0]['destinations']

interface MorePages {
  hasMore: boolean
  isLoadingMore: boolean
  moreError: boolean
  loadMore: () => void
}

interface SelectionGroupOptions {
  selection: DocumentSelection
  pickable: readonly SelectionKey[]
  more?: MorePages
  destinations: Destinations
  currentFolderId: string | null | undefined
  dropInFolder: (items: readonly SelectionKey[], folderId: string | null) => Promise<void>
  moveItems: (keys: readonly SelectionKey[], folderId: string | null, folderName?: string) => Promise<number>
  reloadSummary: () => Promise<unknown> | void
  downloadZip?: (documentIds: readonly string[], folderIds?: readonly string[]) => void
  scope: DocumentScope
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  mayChange?: boolean
}

export interface SelectionGroup {
  dragGroup: DocumentDragGroup
  selectionMenu: DocumentSelectionMenu | null
  dropDocumentsInFolder: (items: readonly SelectionKey[], folderId: string | null) => void
  openMoveSheet: () => void
  moveSheet: ReactNode
  selectAll: () => void
  selectingAll: boolean
  cut: (keys: readonly SelectionKey[]) => void
  paste: (folderId: string | null) => void
  hasCut: boolean
  downloadSelection?: () => void
  openDeleteDialog: () => void
  deleteDialog: ReactNode
}

export function useSelectionGroup({
  selection,
  pickable,
  more,
  destinations,
  currentFolderId,
  dropInFolder,
  moveItems,
  reloadSummary,
  downloadZip,
  scope,
  binMany,
  mayChange = true,
}: SelectionGroupOptions): SelectionGroup {
  const t = useTranslations(filesCopy)
  const { exit } = selection
  const [moveSheetOpen, setMoveSheetOpen] = useState(false)
  const openMoveSheet = useCallback(() => setMoveSheetOpen(true), [])
  const selectionNow = useRef(selection)
  selectionNow.current = selection
  const pickableNow = useRef(pickable)
  pickableNow.current = pickable
  const { active, selectedKeys, set, replace } = selection
  useEffect(() => {
    if (!active) return
    const shown = new Set(pickable)
    const kept = [...selectedKeys].filter((key) => shown.has(key))
    if (kept.length < selectedKeys.size) set(kept)
  }, [active, selectedKeys, pickable, set])

  const dragGroup = useMemo<DocumentDragGroup>(
    () => ({
      keysWith: (key) => {
        const { active, selectedKeys } = selectionNow.current
        if (!active || !selectedKeys.has(key)) return [key]
        return pickableNow.current.filter((picked) => selectedKeys.has(picked))
      },
      label: (count) =>
        t(folderIdsOf(selectionNow.current.selectedKeys).length > 0 ? 'selection.mixed.dragCount' : 'selection.dragCount', { count }),
    }),
    [t]
  )

  const dropDocumentsInFolder = useCallback(
    (items: readonly SelectionKey[], folderId: string | null) => {
      if (items.length < 2) {
        void dropInFolder(items, folderId)
        return
      }
      void moveItems(items, folderId).then((moved) => {
        if (moved > 0) exit()
        void reloadSummary()
      })
    },
    [dropInFolder, moveItems, reloadSummary, exit]
  )
  const selectedNow = (): SelectionKey[] => pickableNow.current.filter((key) => selectionNow.current.selectedKeys.has(key))
  const mixed = folderIdsOf(selection.selectedKeys).length > 0

  const canMove = mayChange && destinations.length > 0
  const downloadSelection = useMemo(
    () =>
      downloadZip
        ? () => {
            const keys = pickableNow.current.filter((key) => selectionNow.current.selectedKeys.has(key))
            downloadZip(documentIdsOf(keys), folderIdsOf(keys))
          }
        : undefined,
    [downloadZip]
  )
  const remove = useSelectionDelete({ selection, scope, binMany })
  const deleteEntry = mayChange ? remove.entry : null
  const selectionMenu = useMemo<DocumentSelectionMenu | null>(() => {
    const count = selection.selectedKeys.size
    if (!selection.active || count < 2) return null
    return {
      ids: selection.selectedKeys,
      entries: [
        { type: 'label', label: t('selection.count', { count }) },
        ...(canMove
          ? [
              {
                type: 'item' as const,
                id: 'selection-move',
                label: t(mixed ? 'picker.titleManyMixed' : 'picker.titleMany', { count }),
                icon: FolderInput,
                onSelect: openMoveSheet,
                testId: 'selection-menu-move',
              },
            ]
          : []),
        ...(downloadSelection
          ? [
              {
                type: 'item' as const,
                id: 'selection-download-zip',
                label: t('zipDownload.action'),
                icon: Download,
                onSelect: downloadSelection,
                testId: 'selection-menu-download-zip',
                attr: 'document-zip-download',
              },
            ]
          : []),
        ...(deleteEntry ? [deleteEntry] : []),
        { type: 'separator' },
        { type: 'item', id: 'selection-clear', label: t('selection.clear'), icon: X, onSelect: exit, testId: 'selection-menu-clear' },
      ],
    }
  }, [selection.active, selection.selectedKeys, canMove, mixed, openMoveSheet, downloadSelection, exit, t, deleteEntry])

  const moveSelection = async (folderId: string | null, folderName: string): Promise<void> => {
    setMoveSheetOpen(false)
    const keys = selectedNow()
    const moved = await moveItems(keys, folderId, folderName)
    if (moved > 0) exit()
    void reloadSummary()
  }
  const moveSheet = (
    <FolderPickerSheet
      open={moveSheetOpen}
      onOpenChange={setMoveSheetOpen}
      title={t(mixed ? 'picker.titleManyMixed' : 'picker.titleMany', { count: selection.selectedKeys.size })}
      destinations={moveSheetOpen ? outsideOf(destinations, folderIdsOf(selection.selectedKeys)) : destinations}
      currentFolderId={currentFolderId}
      onPick={(folderId, folderName) => void moveSelection(folderId, folderName)}
    />
  )

  const [selectingAll, setSelectingAll] = useState(false)
  const selectAll = useCallback(() => {
    replace(pickable)
    if (more?.hasMore) setSelectingAll(true)
  }, [more?.hasMore, pickable, replace])
  useEffect(() => {
    if (!selectingAll || !more) return
    if (more.moreError || !active) setSelectingAll(false)
    else if (more.hasMore) {
      if (!more.isLoadingMore) more.loadMore()
    } else {
      setSelectingAll(false)
      set(pickable)
    }
  }, [selectingAll, more, active, pickable, set])

  const [cutKeys, setCutKeys] = useState<readonly SelectionKey[]>([])
  const cut = useCallback(
    (keys: readonly SelectionKey[]) => {
      setCutKeys(keys)
      toast.info(t('selection.cut', { count: keys.length }))
    },
    [t]
  )
  const paste = useCallback(
    (folderId: string | null) => {
      if (cutKeys.length === 0) return
      const keys = cutKeys
      void moveItems(keys, folderId).then((moved) => {
        if (moved > 0) setCutKeys([])
        void reloadSummary()
      })
    },
    [cutKeys, moveItems, reloadSummary]
  )

  return { cut, paste, hasCut: cutKeys.length > 0, dragGroup, selectionMenu, dropDocumentsInFolder, openMoveSheet, moveSheet, selectAll, selectingAll, downloadSelection, openDeleteDialog: remove.openDialog, deleteDialog: remove.dialog }
}

export function outsideOf(destinations: Destinations, folderIds: readonly string[]): Destinations {
  if (folderIds.length === 0) return destinations
  const moving = new Set(folderIds)
  const parentOf = new Map(destinations.map(({ folder }) => [folder.id, folder.parentId ?? null]))
  const inside = (id: string | null): boolean => {
    for (let at = id, steps = 0; at !== null && steps <= parentOf.size; at = parentOf.get(at) ?? null, steps += 1) {
      if (moving.has(at)) return true
    }
    return false
  }
  return destinations.filter(({ folder }) => !inside(folder.id))
}

export function SelectionGroupProvider({ group, children }: { group: SelectionGroup; children: ReactNode }): ReactNode {
  return (
    <DocumentDragGroupContext.Provider value={group.dragGroup}>
      <DocumentSelectionMenuContext.Provider value={group.selectionMenu}>{children}</DocumentSelectionMenuContext.Provider>
    </DocumentDragGroupContext.Provider>
  )
}

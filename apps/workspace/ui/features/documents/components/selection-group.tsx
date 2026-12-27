'use client'

import { toast } from 'sonner'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, Download, FolderInput, X } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { SelectionMenuProvider, type DocumentSelectionMenu } from './document-actions'
import { FolderPickerSheet } from './folder-picker-sheet'
import { CopyPickerSheet } from './copy-picker-sheet'
import type { CopyPlace } from '../lib/copy-shelf'
import { useSelectionDelete } from './selection-delete'
import { DocumentDragGroupContext, type DocumentDragGroup, type DropHow } from '../hooks/use-document-drag'
import type { CopyItems } from '../hooks/use-copy-run'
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
  copyItems: CopyItems
  mayCopy?: boolean
  pagesOnly?: boolean
  reloadSummary: () => Promise<unknown> | void
  downloadZip?: (documentIds: readonly string[], folderIds?: readonly string[]) => void
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  mayWriteFolder?: (folderId: string) => boolean
  mayChange?: boolean
}

export interface SelectionGroup {
  dragGroup: DocumentDragGroup
  selectionMenu: DocumentSelectionMenu | null
  dropDocumentsInFolder: (items: readonly SelectionKey[], folderId: string | null, how?: DropHow) => void
  openMoveSheet: () => void
  openCopySheet?: () => void
  moveSheet: ReactNode
  selectAll: () => void
  selectingAll: boolean
  cut: (keys: readonly SelectionKey[]) => void
  copy: (keys: readonly SelectionKey[]) => void
  paste: (folderId: string | null) => void
  hasClipboard: boolean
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
  copyItems,
  reloadSummary,
  downloadZip,
  binMany,
  mayWriteFolder,
  mayChange = true,
  mayCopy = mayChange,
  pagesOnly = false,
}: SelectionGroupOptions): SelectionGroup {
  const t = useTranslations(filesCopy)
  const { exit } = selection
  const [moveSheetOpen, setMoveSheetOpen] = useState(false)
  const openMoveSheet = useCallback(() => setMoveSheetOpen(true), [])
  const [copySheetOpen, setCopySheetOpen] = useState(false)
  const openCopySheet = useCallback(() => setCopySheetOpen(true), [])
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
    (items: readonly SelectionKey[], folderId: string | null, how: DropHow = 'move') => {
      if (how === 'copy') {
        void copyItems(items, folderId).then(() => void reloadSummary())
        return
      }
      if (items.length < 2) {
        void dropInFolder(items, folderId)
        return
      }
      void moveItems(items, folderId).then((moved) => {
        if (moved > 0) exit()
        void reloadSummary()
      })
    },
    [dropInFolder, moveItems, copyItems, reloadSummary, exit]
  )
  const selectedNow = (): SelectionKey[] => pickableNow.current.filter((key) => selectionNow.current.selectedKeys.has(key))
  const mixed = folderIdsOf(selection.selectedKeys).length > 0

  const canMove = mayChange && destinations.length > 0
  const canCopy = mayCopy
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
  const remove = useSelectionDelete({ selection, binMany, mayWriteFolder })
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
        ...(canCopy
          ? [
              {
                type: 'item' as const,
                id: 'selection-copy',
                label: t(mixed ? 'copyRun.titleManyMixed' : 'copyRun.titleMany', { count }),
                icon: Copy,
                onSelect: openCopySheet,
                testId: 'selection-menu-copy',
                attr: 'files-selection-copy',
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
  }, [selection.active, selection.selectedKeys, canMove, canCopy, mixed, openMoveSheet, openCopySheet, downloadSelection, exit, t, deleteEntry])

  const moveSelection = async (folderId: string | null, folderName: string): Promise<void> => {
    setMoveSheetOpen(false)
    const keys = selectedNow()
    const moved = await moveItems(keys, folderId, folderName)
    if (moved > 0) exit()
    void reloadSummary()
  }
  const copySelection = async (folderId: string | null, folderName: string, place?: CopyPlace): Promise<void> => {
    setCopySheetOpen(false)
    await copyItems(selectedNow(), folderId, folderName, place)
    void reloadSummary()
  }
  const moveSheet = (
    <>
    <FolderPickerSheet
      open={moveSheetOpen}
      onOpenChange={setMoveSheetOpen}
      title={t(mixed ? 'picker.titleManyMixed' : 'picker.titleMany', { count: selection.selectedKeys.size })}
      destinations={moveSheetOpen ? outsideOf(destinations, folderIdsOf(selection.selectedKeys)) : destinations}
      currentFolderId={currentFolderId}
      onPick={(folderId, folderName) => void moveSelection(folderId, folderName)}
    />
    <CopyPickerSheet
      open={copySheetOpen}
      onOpenChange={setCopySheetOpen}
      title={t(mixed ? 'copyRun.titleManyMixed' : 'copyRun.titleMany', { count: selection.selectedKeys.size })}
      description={t('copyRun.description')}
      destinations={copySheetOpen ? outsideOf(destinations, folderIdsOf(selection.selectedKeys)) : destinations}
      pagesOnly={pagesOnly}
      onPick={(folderId, folderName, place) => void copySelection(folderId, folderName, place)}
    />
    </>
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

  const [clipboard, setClipboard] = useState<Clipboard | null>(null)
  const cut = useCallback(
    (keys: readonly SelectionKey[]) => {
      setClipboard({ keys, mode: 'cut' })
      toast.info(t('selection.cut', { count: keys.length }))
    },
    [t]
  )
  const copy = useCallback(
    (keys: readonly SelectionKey[]) => {
      if (keys.length === 0) return
      setClipboard({ keys, mode: 'copy' })
      toast.info(t(folderIdsOf(keys).length > 0 ? 'copyRun.markedMixed' : 'copyRun.marked', { count: keys.length }))
    },
    [t]
  )
  const paste = useCallback(
    (folderId: string | null) => {
      if (!clipboard) return
      if (clipboard.mode === 'copy') {
        void copyItems(clipboard.keys, folderId).then(() => void reloadSummary())
        return
      }
      void moveItems(clipboard.keys, folderId).then((moved) => {
        if (moved > 0) setClipboard(null)
        void reloadSummary()
      })
    },
    [clipboard, moveItems, copyItems, reloadSummary]
  )

  return { openCopySheet: canCopy ? openCopySheet : undefined, cut, copy, paste, hasClipboard: clipboard !== null, dragGroup, selectionMenu, dropDocumentsInFolder, openMoveSheet, moveSheet, selectAll, selectingAll, downloadSelection, openDeleteDialog: remove.openDialog, deleteDialog: remove.dialog }
}

interface Clipboard {
  keys: readonly SelectionKey[]
  mode: 'cut' | 'copy'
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
      <SelectionMenuProvider menu={group.selectionMenu}>{children}</SelectionMenuProvider>
    </DocumentDragGroupContext.Provider>
  )
}

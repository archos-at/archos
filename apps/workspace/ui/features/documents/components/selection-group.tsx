'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FolderInput, X } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { DocumentSelectionMenuContext, type DocumentSelectionMenu } from './document-actions'
import { FolderPickerSheet } from './folder-picker-sheet'
import { useSelectionDelete } from './selection-delete'
import type { DocumentScope } from './document-actions/document-scope'
import { DocumentDragGroupContext, type DocumentDragGroup } from '../hooks/use-document-drag'
import type { DocumentSelection } from '../hooks/use-document-selection'

type Destinations = Parameters<typeof FolderPickerSheet>[0]['destinations']

interface SelectionGroupOptions {
  selection: DocumentSelection
  pickable: readonly string[]
  destinations: Destinations
  currentFolderId: string | null | undefined
  dropInFolder: (documentIds: readonly string[], folderId: string | null) => Promise<void>
  moveMany: (documentIds: readonly string[], folderId: string | null, folderName?: string) => Promise<number>
  reloadSummary: () => Promise<unknown> | void
  scope: DocumentScope
  binMany: (documentIds: readonly string[]) => Promise<void>
}

export interface SelectionGroup {
  dragGroup: DocumentDragGroup
  selectionMenu: DocumentSelectionMenu | null
  dropDocumentsInFolder: (documentIds: readonly string[], folderId: string | null) => void
  openMoveSheet: () => void
  moveSheet: ReactNode
  openDeleteDialog: () => void
  deleteDialog: ReactNode
}

export function useSelectionGroup({
  selection,
  pickable,
  destinations,
  currentFolderId,
  dropInFolder,
  moveMany,
  reloadSummary,
  scope,
  binMany,
}: SelectionGroupOptions): SelectionGroup {
  const t = useTranslations(filesCopy)
  const { exit } = selection
  const [moveSheetOpen, setMoveSheetOpen] = useState(false)
  const openMoveSheet = useCallback(() => setMoveSheetOpen(true), [])
  const selectionNow = useRef(selection)
  selectionNow.current = selection
  const pickableNow = useRef(pickable)
  pickableNow.current = pickable
  const { active, selectedIds, set } = selection
  useEffect(() => {
    if (!active) return
    const shown = new Set(pickable)
    const kept = [...selectedIds].filter((id) => shown.has(id))
    if (kept.length < selectedIds.size) set(kept)
  }, [active, selectedIds, pickable, set])

  const dragGroup = useMemo<DocumentDragGroup>(
    () => ({
      idsWith: (documentId) => {
        const { active, selectedIds } = selectionNow.current
        if (!active || !selectedIds.has(documentId)) return [documentId]
        return pickableNow.current.filter((id) => selectedIds.has(id))
      },
      label: (count) => t('selection.dragCount', { count }),
    }),
    [t]
  )

  const dropDocumentsInFolder = useCallback(
    (documentIds: readonly string[], folderId: string | null) => {
      if (documentIds.length > 1) exit()
      void dropInFolder(documentIds, folderId)
    },
    [dropInFolder, exit]
  )

  const canMove = destinations.length > 0
  const remove = useSelectionDelete({ selection, scope, binMany })
  const deleteEntry = remove.entry
  const selectionMenu = useMemo<DocumentSelectionMenu | null>(() => {
    const count = selection.selectedIds.size
    if (!selection.active || count < 2) return null
    return {
      ids: selection.selectedIds,
      entries: [
        { type: 'label', label: t('selection.count', { count }) },
        ...(canMove
          ? [
              {
                type: 'item' as const,
                id: 'selection-move',
                label: t('picker.titleMany', { count }),
                icon: FolderInput,
                onSelect: openMoveSheet,
                testId: 'selection-menu-move',
              },
            ]
          : []),
        deleteEntry,
        { type: 'separator' },
        { type: 'item', id: 'selection-clear', label: t('selection.clear'), icon: X, onSelect: exit, testId: 'selection-menu-clear' },
      ],
    }
  }, [selection.active, selection.selectedIds, canMove, openMoveSheet, exit, t, deleteEntry])

  const moveSelection = async (folderId: string | null, folderName: string): Promise<void> => {
    setMoveSheetOpen(false)
    const ids = [...selection.selectedIds]
    exit()
    await moveMany(ids, folderId, folderName)
    void reloadSummary()
  }
  const moveSheet = (
    <FolderPickerSheet
      open={moveSheetOpen}
      onOpenChange={setMoveSheetOpen}
      title={t('picker.titleMany', { count: selection.selectedIds.size })}
      destinations={destinations}
      currentFolderId={currentFolderId}
      onPick={(folderId, folderName) => void moveSelection(folderId, folderName)}
    />
  )

  return { dragGroup, selectionMenu, dropDocumentsInFolder, openMoveSheet, moveSheet, openDeleteDialog: remove.openDialog, deleteDialog: remove.dialog }
}

export function SelectionGroupProvider({ group, children }: { group: SelectionGroup; children: ReactNode }): ReactNode {
  return (
    <DocumentDragGroupContext.Provider value={group.dragGroup}>
      <DocumentSelectionMenuContext.Provider value={group.selectionMenu}>{children}</DocumentSelectionMenuContext.Provider>
    </DocumentDragGroupContext.Provider>
  )
}

'use client'

import { useMemo, useState, type JSX } from 'react'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import type { FolderItem } from '../file-types'
import { useShelfFolders } from '../hooks/use-copy-shelves'
import { sortedFolderDestinations } from '../lib/folder-path-label'
import { FolderCreateContext } from './folder-picker-create'
import { FolderPickerSheet, type FolderPickerSheetProps } from './folder-picker-sheet'

export function ShelfFolderPickerSheet({
  shelf,
  pending = false,
  onPick,
  ...sheet
}: Omit<FolderPickerSheetProps, 'destinations' | 'canPick' | 'failed' | 'onPick'> & {
  shelf: CopyTarget
  onPick: (folderId: string | null, label: string, folders: readonly FolderItem[]) => void
}): JSX.Element {
  const [asked, setAsked] = useState(sheet.open)
  if (sheet.open && !asked) setAsked(true)
  const held = useShelfFolders(asked ? shelf : null)
  const destinations = useMemo(() => sortedFolderDestinations(held?.folders ?? []), [held?.folders])
  const isReading = held === null || held.loading
  return (
    <FolderCreateContext.Provider value={isReading ? null : held.folderCreate}>
      <FolderPickerSheet
        {...sheet}
        destinations={destinations}
        pending={pending || isReading}
        failed={held?.error}
        canPick={held?.folderCreate.mayCreateIn}
        onPick={(folderId, label) => onPick(folderId, label, held?.folders ?? [])}
      />
    </FolderCreateContext.Provider>
  )
}

import { FolderPlus, FolderUp, NotebookText, Upload } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { defaultDirectionFor, type FileSort, type FileSortKey } from '../lib/file-sort'

export interface ListingActionLabels {
  newPage: string
  newFolder: string
  uploadFiles: string
  uploadFolder: string
  viewCards: string
  viewList: string
  sortName: string
  sortStatus: string
  sortSize: string
  sortType: string
  sortAdded: string
  sortEdited: string
}

export interface ListingActionEntriesInput {
  labels: ListingActionLabels
  view: 'cards' | 'list'
  sort: FileSort
  isCreatingPage?: boolean
  onNewPage?: () => void
  onNewFolder?: () => void
  onUploadFiles?: () => void
  onUploadFolder?: () => void
  onViewChange?: (view: 'cards' | 'list') => void
  onSortChange?: (sort: FileSort) => void
}

const SORT_KEYS: { key: FileSortKey; labelKey: keyof Pick<ListingActionLabels, 'sortName' | 'sortStatus' | 'sortSize' | 'sortAdded' | 'sortEdited' | 'sortType'> }[] = [
  { key: 'edited', labelKey: 'sortEdited' },
  { key: 'added', labelKey: 'sortAdded' },
  { key: 'name', labelKey: 'sortName' },
  { key: 'type', labelKey: 'sortType' },
  { key: 'status', labelKey: 'sortStatus' },
  { key: 'size', labelKey: 'sortSize' },
]

export function listingActionEntries({
  labels,
  view,
  sort,
  isCreatingPage = false,
  onNewPage,
  onNewFolder,
  onUploadFiles,
  onUploadFolder,
  onViewChange,
  onSortChange,
}: ListingActionEntriesInput): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = []

  if (onNewPage) {
    entries.push({
      type: 'item',
      id: 'new-page',
      label: labels.newPage,
      icon: NotebookText,
      disabled: isCreatingPage,
      onSelect: onNewPage,
      testId: 'listing-new-page',
      attr: 'listing-new-page',
    })
  }
  if (onNewFolder) {
    entries.push({
      type: 'item',
      id: 'new-folder',
      label: labels.newFolder,
      icon: FolderPlus,
      onSelect: onNewFolder,
      testId: 'listing-action-new-folder',
    })
  }
  if (onUploadFiles) {
    entries.push({
      type: 'item',
      id: 'upload-files',
      label: labels.uploadFiles,
      icon: Upload,
      onSelect: onUploadFiles,
      testId: 'listing-action-upload-files',
    })
  }
  if (onUploadFolder) {
    entries.push({
      type: 'item',
      id: 'upload-folder',
      label: labels.uploadFolder,
      icon: FolderUp,
      onSelect: onUploadFolder,
      testId: 'listing-action-upload-folder',
    })
  }

  if (onViewChange) {
    if (entries.length > 0) entries.push({ type: 'separator' })
    entries.push({
      type: 'radio-group',
      value: view,
      onValueChange: (value) => {
        if (value === 'cards' || value === 'list') onViewChange(value)
      },
      items: [
        { value: 'cards', label: labels.viewCards, testId: 'listing-view-cards' },
        { value: 'list', label: labels.viewList, testId: 'listing-view-list' },
      ],
    })
  }

  if (onSortChange) {
    entries.push({ type: 'separator' })
    entries.push({
      type: 'radio-group',
      value: sort.key,
      onValueChange: (value) => {
        const key = SORT_KEYS.find((row) => row.key === value)?.key
        if (!key) return
        onSortChange({
          key,
          direction: defaultDirectionFor(key),
        })
      },
      items: SORT_KEYS.map((row) => ({
        value: row.key,
        label: labels[row.labelKey],
        testId: `listing-sort-${row.key}`,
      })),
    })
  }

  return entries
}

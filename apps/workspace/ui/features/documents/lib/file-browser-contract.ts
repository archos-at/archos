import type { Ref } from 'react'
import type { CopyPlace } from './copy-shelf'
import type { FileItem, FolderItem } from '../file-types'
import type { SelectionKey } from './selection-key'

export interface FolderNavigation {
  folders: FolderItem[]
  currentFolderId: string | null
  onNavigate: (id: string | null) => void
  onCreateFolder: (name: string, parentId?: string) => Promise<boolean>
  onRenameFolder: (folderId: string, name: string) => Promise<boolean>
  onDeleteFolder: (folderId: string) => Promise<boolean>
  readOnly?: boolean
  onEditFolderAccess?: (folderId: string) => void
  onDescribeFolder?: (folderId: string) => void
  onCopyFolder?: (folderId: string, parentId: string | null, parentName?: string, place?: CopyPlace) => void
  rootAccess?: 'read' | 'write'
}

export function mayWriteAt(folderNav: FolderNavigation | undefined, folderId: string | null): boolean {
  if (!folderNav) return true
  if (folderId === null) return folderNav.rootAccess !== 'read'
  return folderNav.folders.find((folder) => folder.id === folderId)?.access !== 'read'
}

export interface FileBrowserSelection {
  active: boolean
  selectedKeys: ReadonlySet<SelectionKey>
  onToggle: (key: SelectionKey) => void
  onStart?: () => void
  toggleRef?: Ref<HTMLButtonElement>
  onReplace?: (keys: readonly SelectionKey[]) => void
  onClear?: () => void
  onSelectAll?: () => void
  onDelete?: () => void
  onCut?: (keys: readonly SelectionKey[]) => void
  onCopy?: (keys: readonly SelectionKey[]) => void
}

export interface BriefSlice {
  files: readonly FileItem[]
  label: string
  onClear: () => void
  loading?: boolean
}

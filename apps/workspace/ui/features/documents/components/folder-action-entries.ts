import { Copy, CopyPlus, Download, ExternalLink, FolderInput, FolderPlus, Link2, Lock, NotebookText, Pencil, Trash2, Eye, Text, Upload } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import type { PathFolder } from '../lib/folder-path-label'

export interface FolderActionLabels {
  open: string
  newInside: string
  newPageInside?: string
  rename: string
  move: string
  delete: string
  access?: string
  describe?: string
  readOnly?: string
  downloadZip?: string
  uploadInto?: string
  duplicate?: string
  copyTo?: string
  copyLink?: string
  linkOpensFor?: string
  openNewTab?: string
}

export interface FolderActionEntriesInput {
  folder: PathFolder
  labels: FolderActionLabels
  folders?: readonly PathFolder[]
  isMoving?: boolean
  isCreatingPage?: boolean
  onOpen: () => void
  onNewPageInside?: () => void
  onNewInside?: () => void
  onRename: () => void
  onDescribe?: () => void
  onMove?: (parentId: string | null, parentName: string) => void
  onPickMoveTarget?: () => void
  onAccess?: () => void
  onDelete: () => void
  onDownloadZip?: () => void
  onUploadInto?: () => void
  onDuplicate?: () => void
  onPickCopyTarget?: () => void
  onCopyLink?: () => void
  onOpenNewTab?: () => void
  readOnly?: boolean
}

export function folderActionEntries({
  folder,
  labels,
  folders,
  isMoving = false,
  isCreatingPage = false,
  onOpen,
  onNewPageInside,
  onNewInside,
  onRename,
  onDescribe,
  onMove,
  onPickMoveTarget,
  onAccess,
  onDelete,
  onDownloadZip,
  onUploadInto,
  onDuplicate,
  onPickCopyTarget,
  onCopyLink,
  onOpenNewTab,
  readOnly = false,
}: FolderActionEntriesInput): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = [
    {
      type: 'item',
      id: 'open',
      label: labels.open,
      icon: Eye,
      onSelect: onOpen,
      testId: `folder-action-open-${folder.id}`,
    },
  ]

  if (onOpenNewTab && labels.openNewTab) {
    entries.push({
      type: 'item',
      id: 'open-new-tab',
      label: labels.openNewTab,
      icon: ExternalLink,
      onSelect: onOpenNewTab,
      testId: `folder-action-open-new-tab-${folder.id}`,
    })
  }

  if (onDownloadZip && labels.downloadZip) {
    entries.push({
      type: 'item',
      id: 'download-zip',
      label: labels.downloadZip,
      icon: Download,
      onSelect: onDownloadZip,
      testId: `folder-action-download-zip-${folder.id}`,
      attr: 'folder-zip-download',
    })
  }

  if (onPickCopyTarget && labels.copyTo) {
    entries.push({
      type: 'item',
      id: 'copy-to',
      label: labels.copyTo,
      icon: Copy,
      onSelect: onPickCopyTarget,
      testId: `folder-action-copy-to-${folder.id}`,
      attr: 'folder-copy-to',
    })
  }

  if (onCopyLink && labels.copyLink) {
    entries.push({
      type: 'item',
      id: 'copy-link',
      label: labels.copyLink,
      hint: labels.linkOpensFor,
      icon: Link2,
      onSelect: onCopyLink,
      testId: `folder-action-copy-link-${folder.id}`,
    })
  }

  if (readOnly) {
    entries.push({
      type: 'item',
      id: 'read-only',
      label: labels.readOnly ?? '',
      icon: Lock,
      disabled: true,
      onSelect: () => undefined,
      testId: `folder-action-read-only-${folder.id}`,
    })
    return entries
  }

  if (onNewPageInside && labels.newPageInside) {
    entries.push({
      type: 'item',
      id: 'new-page-inside',
      label: labels.newPageInside,
      icon: NotebookText,
      disabled: isCreatingPage,
      onSelect: onNewPageInside,
      testId: `folder-action-new-page-${folder.id}`,
      attr: 'folder-new-page',
    })
  }

  if (onUploadInto && labels.uploadInto) {
    entries.push({
      type: 'item',
      id: 'upload-into',
      label: labels.uploadInto,
      icon: Upload,
      onSelect: onUploadInto,
      testId: `folder-action-upload-into-${folder.id}`,
    })
  }

  if (onNewInside) {
    entries.push({
      type: 'item',
      id: 'new-inside',
      label: labels.newInside,
      icon: FolderPlus,
      onSelect: onNewInside,
      testId: `folder-action-new-${folder.id}`,
    })
  }

  entries.push({ type: 'separator' })
  entries.push({
    type: 'item',
    id: 'rename',
    label: labels.rename,
    icon: Pencil,
    shortcut: 'rename',
    movesFocus: true,
    onSelect: onRename,
    testId: `folder-action-rename-${folder.id}`,
  })

  if (onDuplicate && labels.duplicate) {
    entries.push({
      type: 'item',
      id: 'duplicate',
      label: labels.duplicate,
      icon: CopyPlus,
      onSelect: onDuplicate,
      testId: `folder-action-duplicate-${folder.id}`,
      attr: 'folder-duplicate',
    })
  }

  if (onDescribe && labels.describe) {
    entries.push({
      type: 'item',
      id: 'describe',
      label: labels.describe,
      icon: Text,
      onSelect: onDescribe,
      testId: `folder-action-describe-${folder.id}`,
    })
  }

  if (onMove && onPickMoveTarget && folders && folders.length > 0) {
    entries.push({
      type: 'item',
      id: 'move',
      label: labels.move,
      icon: FolderInput,
      disabled: isMoving,
      onSelect: onPickMoveTarget,
      testId: `folder-action-move-${folder.id}`,
    })
  }

  if (onAccess && labels.access) {
    entries.push({
      type: 'item',
      id: 'access',
      label: labels.access,
      icon: Lock,
      onSelect: onAccess,
      testId: `folder-action-access-${folder.id}`,
    })
  }

  entries.push({ type: 'separator' })
  entries.push({
    type: 'item',
    id: 'delete',
    label: labels.delete,
    icon: Trash2,
    variant: 'destructive',
    shortcut: 'delete',
    onSelect: onDelete,
    testId: `folder-delete-${folder.id}`,
  })

  return entries
}

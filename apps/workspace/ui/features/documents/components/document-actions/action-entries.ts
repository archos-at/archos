import {
  CheckSquare,
  Copy,
  CopyPlus,
  Download,
  FileDown,
  FolderInput,
  FolderOpen,
  FolderTree,
  FileInput,
  FileOutput,
  MessageSquareText,
  Pencil,
  Printer,
  RotateCcw,
  Trash2,
  Ban,
  Eye,
  ExternalLink,
  Link2,
  Lock,
  Tag,
} from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { isRenditionSource } from '@/lib/documents/preview-types'
import { isPrintable } from '../../lib/printable'
import { isPageFile, type ListedDocument } from '../../document-kind'
import { isCitableStatus, isFailedStatus, isSettlingStatus } from '../document-status'
import { sortedFolderDestinations, type FolderDestination, type PathFolder } from '../../lib/folder-path-label'
import type { ActionableDocument } from './use-document-actions'

export type DocumentActionKind =
  | 'readOnly'
  | 'open'
  | 'ask'
  | 'select'
  | 'download'
  | 'downloadPdf'
  | 'print'
  | 'rename'
  | 'move'
  | 'moveIntoPage'
  | 'takeOutOfPage'
  | 'duplicate'
  | 'copyTo'
  | 'copyOriginPath'
  | 'copyLink'
  | 'openNewTab'
  | 'tags'
  | 'showInFolder'
  | 'delete'
  | 'reingest'
  | 'cancel'

export const DEFAULT_DOCUMENT_ACTIONS: readonly DocumentActionKind[] = [
  'open',
  'openNewTab',
  'showInFolder',
  'ask',
  'select',
  'download',
  'downloadPdf',
  'print',
  'rename',
  'move',
  'moveIntoPage',
  'takeOutOfPage',
  'duplicate',
  'copyTo',
  'tags',
  'copyLink',
  'copyOriginPath',
  'delete',
  'reingest',
  'cancel',
]

export const READ_ONLY_DOCUMENT_ACTIONS: readonly DocumentActionKind[] = [
  'readOnly',
  'open',
  'openNewTab',
  'showInFolder',
  'ask',
  'download',
  'downloadPdf',
  'print',
  'copyTo',
  'copyLink',
  'copyOriginPath',
]

export interface DocumentActionLabels {
  readOnly?: string
  open: string
  ask: string
  select: string
  download: string
  downloadPdf: string
  print?: string
  rename: string
  move: string
  moveIntoPage?: string
  takeOutOfPage?: string
  duplicate?: string
  copyTo?: string
  copyOriginPath: string
  copyLink?: string
  linkOpensFor?: string
  openNewTab?: string
  tags?: string
  showInFolder?: string
  delete: string
  reingest: string
  reingesting: string
  cancel: string
  cancelling: string
}

export interface DocumentActionEntriesInput {
  document: ActionableDocument & { originPath?: string | null }
  labels: DocumentActionLabels
  actions?: readonly DocumentActionKind[]
  canManage?: boolean
  folders?: readonly PathFolder[]
  destinations?: readonly FolderDestination[]
  readsFoldersWhenAsked?: boolean
  isDownloading?: boolean
  isReingesting?: boolean
  isCancelling?: boolean
  isMoving?: boolean
  onOpen?: () => void
  onAsk?: () => void
  onSelect?: () => void
  onPickMoveTarget?: () => void
  onPickParentPage?: () => void
  onTakeOutOfPage?: () => void
  onDuplicate?: () => void
  onPickCopyTarget?: () => void
  onDownload: () => void
  onDownloadPdf?: () => void
  onPrint?: () => void
  onRename: () => void
  onDelete: () => void
  onReingest: () => void
  onCancel: () => void
  onCopyOriginPath?: () => void
  onCopyLink?: () => void
  onOpenNewTab?: () => void
  onEditTags?: () => void
  onShowInFolder?: () => void
}

export type ReingestOffer = 'retry' | 'reread'

export function offersKeyedAction(
  kind: 'rename' | 'delete',
  actions: readonly DocumentActionKind[],
  canManage: boolean
): boolean {
  return canManage && actions.includes(kind)
}

export function reingestOffer(
  document: Pick<ActionableDocument, 'status' | 'authoredBy' | 'retryable'> & ListedDocument
): ReingestOffer | null {
  const status = document.status
  if (isFailedStatus(status)) return document.retryable === false ? null : 'retry'
  if (status === 'uploaded') return 'retry'
  if (isSettlingStatus(status)) return status === 'uploading' ? null : 'retry'
  if (isCitableStatus(status) && (document.authoredBy ?? 'user') === 'user' && !isPageFile(document)) return 'reread'
  return null
}

export function cancelOffer(document: Pick<ActionableDocument, 'status'>): boolean {
  return isSettlingStatus(document.status) && document.status !== 'uploading'
}

export function documentActionEntries({
  document,
  labels,
  actions = DEFAULT_DOCUMENT_ACTIONS,
  canManage = true,
  folders,
  destinations: sortedDestinations,
  readsFoldersWhenAsked = false,
  isDownloading = false,
  isReingesting = false,
  isCancelling = false,
  isMoving = false,
  onOpen,
  onAsk,
  onSelect,
  onPickMoveTarget,
  onPickParentPage,
  onTakeOutOfPage,
  onDuplicate,
  onPickCopyTarget,
  onDownload,
  onDownloadPdf,
  onPrint,
  onRename,
  onDelete,
  onReingest,
  onCancel,
  onCopyOriginPath,
  onCopyLink,
  onOpenNewTab,
  onEditTags,
  onShowInFolder,
}: DocumentActionEntriesInput): ActionMenuEntry[] {
  const destinations = sortedDestinations ?? (folders ? sortedFolderDestinations(folders) : undefined)
  const offers = (kind: DocumentActionKind): boolean => {
    if (!actions.includes(kind)) return false
    if (kind === 'download') return true
    if (kind === 'readOnly') return Boolean(labels.readOnly)
    if (kind === 'downloadPdf') return Boolean(onDownloadPdf) && isRenditionSource(document)
    if (kind === 'print') return Boolean(onPrint && labels.print) && isPrintable(document)
    if (kind === 'open') return Boolean(onOpen)
    if (kind === 'tags') return canManage && Boolean(onEditTags && labels.tags)
    if (kind === 'copyLink') return Boolean(onCopyLink && labels.copyLink)
    if (kind === 'openNewTab') return Boolean(onOpenNewTab && labels.openNewTab)
    if (kind === 'showInFolder') return Boolean(onShowInFolder && labels.showInFolder)
    if (kind === 'ask') return Boolean(onAsk)
    if (kind === 'select') return canManage && Boolean(onSelect)
    if (kind === 'copyOriginPath') {
      return Boolean(document.originPath && onCopyOriginPath)
    }
    if (kind === 'reingest') return canManage && reingestOffer(document) !== null
    if (kind === 'cancel') return canManage && cancelOffer(document)
    if (kind === 'move') return canManage && Boolean(onPickMoveTarget && (readsFoldersWhenAsked || (destinations && destinations.length > 0)))
    if (kind === 'moveIntoPage') return canManage && Boolean(onPickParentPage && labels.moveIntoPage)
    if (kind === 'takeOutOfPage') return canManage && Boolean(onTakeOutOfPage && labels.takeOutOfPage)
    if (kind === 'duplicate') return canManage && Boolean(onDuplicate && labels.duplicate)
    if (kind === 'copyTo') return Boolean(onPickCopyTarget && labels.copyTo && destinations)
    return canManage
  }

  const offersReadAction = offers('reingest') || offers('cancel')

  const entries: ActionMenuEntry[] = []
  const pushSep = (): void => {
    if (entries.length > 0 && entries[entries.length - 1]?.type !== 'separator') {
      entries.push({ type: 'separator' })
    }
  }

  if (offers('readOnly') && labels.readOnly) {
    entries.push({
      type: 'item',
      id: 'read-only',
      label: labels.readOnly,
      icon: Lock,
      disabled: true,
      onSelect: () => undefined,
      testId: 'document-action-read-only',
    })
    pushSep()
  }

  if (offers('open') && onOpen) {
    entries.push({
      type: 'item',
      id: 'open',
      label: labels.open,
      icon: Eye,
      onSelect: onOpen,
      testId: 'document-action-open',
    })
  }
  if (offers('openNewTab') && onOpenNewTab && labels.openNewTab) {
    entries.push({
      type: 'item',
      id: 'openNewTab',
      label: labels.openNewTab,
      icon: ExternalLink,
      onSelect: onOpenNewTab,
      testId: 'document-action-open-new-tab',
    })
  }
  if (offers('showInFolder') && onShowInFolder && labels.showInFolder) {
    entries.push({
      type: 'item',
      id: 'showInFolder',
      label: labels.showInFolder,
      icon: FolderOpen,
      onSelect: onShowInFolder,
      testId: 'document-action-show-in-folder',
      attr: 'files-show-in-folder',
    })
  }
  if (offers('ask') && onAsk) {
    entries.push({
      type: 'item',
      id: 'ask',
      label: labels.ask,
      icon: MessageSquareText,
      onSelect: onAsk,
      testId: 'document-action-ask',
    })
  }

  if (offers('select') && onSelect) {
    entries.push({
      type: 'item',
      id: 'select',
      label: labels.select,
      icon: CheckSquare,
      onSelect,
      testId: 'document-action-select',
    })
  }

  if (offersReadAction) pushSep()

  if (offers('reingest')) {
    entries.push({
      type: 'item',
      id: 'reingest',
      label: isReingesting ? labels.reingesting : labels.reingest,
      icon: RotateCcw,
      disabled: isReingesting,
      onSelect: onReingest,
      testId: 'document-action-reingest',
    })
  }

  if (offers('cancel')) {
    entries.push({
      type: 'item',
      id: 'cancel',
      label: isCancelling ? labels.cancelling : labels.cancel,
      icon: Ban,
      disabled: isCancelling,
      onSelect: onCancel,
      testId: 'document-action-cancel',
    })
  }

  if (offers('download') || offers('downloadPdf') || offers('print') || offers('rename') || offers('move') || offers('moveIntoPage') || offers('takeOutOfPage') || offers('duplicate') || offers('copyTo') || offers('tags') || offers('copyLink') || offers('copyOriginPath')) {
    pushSep()
  }

  if (offers('download')) {
    entries.push({
      type: 'item',
      id: 'download',
      label: labels.download,
      icon: Download,
      disabled: isDownloading,
      onSelect: onDownload,
      testId: 'document-action-download',
      attr: 'document-download',
    })
  }
  if (offers('downloadPdf') && onDownloadPdf) {
    entries.push({
      type: 'item',
      id: 'downloadPdf',
      label: labels.downloadPdf,
      icon: FileDown,
      disabled: isDownloading,
      onSelect: onDownloadPdf,
      testId: 'document-action-download-pdf',
      attr: 'document-download-pdf',
    })
  }
  if (offers('print') && onPrint && labels.print) {
    entries.push({
      type: 'item',
      id: 'print',
      label: labels.print,
      icon: Printer,
      onSelect: onPrint,
      testId: 'document-action-print',
      attr: 'document-print',
    })
  }
  if (offers('rename')) {
    entries.push({
      type: 'item',
      id: 'rename',
      label: labels.rename,
      icon: Pencil,
      shortcut: 'rename',
      onSelect: onRename,
      testId: 'document-action-rename',
    })
  }
  if (offers('move') && onPickMoveTarget) {
    entries.push({
      type: 'item',
      id: 'move',
      label: labels.move,
      icon: FolderInput,
      disabled: isMoving,
      onSelect: onPickMoveTarget,
      testId: 'document-action-move',
    })
  }
  if (offers('moveIntoPage') && onPickParentPage && labels.moveIntoPage) {
    entries.push({
      type: 'item',
      id: 'moveIntoPage',
      label: labels.moveIntoPage,
      icon: FileInput,
      onSelect: onPickParentPage,
      testId: 'document-action-move-into-page',
      attr: 'page-move-into',
    })
  }
  if (offers('takeOutOfPage') && onTakeOutOfPage && labels.takeOutOfPage) {
    entries.push({
      type: 'item',
      id: 'takeOutOfPage',
      label: labels.takeOutOfPage,
      icon: FileOutput,
      onSelect: onTakeOutOfPage,
      testId: 'document-action-take-out-of-page',
      attr: 'page-take-out',
    })
  }
  if (offers('duplicate') && onDuplicate && labels.duplicate) {
    entries.push({
      type: 'item',
      id: 'duplicate',
      label: labels.duplicate,
      icon: CopyPlus,
      onSelect: onDuplicate,
      testId: 'document-action-duplicate',
      attr: 'files-duplicate',
    })
  }
  if (offers('copyTo') && onPickCopyTarget && labels.copyTo) {
    entries.push({
      type: 'item',
      id: 'copyTo',
      label: labels.copyTo,
      icon: Copy,
      onSelect: onPickCopyTarget,
      testId: 'document-action-copy-to',
      attr: 'files-copy-to',
    })
  }
  if (offers('tags') && onEditTags && labels.tags) {
    entries.push({
      type: 'item',
      id: 'tags',
      label: labels.tags,
      icon: Tag,
      onSelect: onEditTags,
      testId: 'document-action-tags',
    })
  }
  if (offers('copyLink') && onCopyLink && labels.copyLink) {
    entries.push({
      type: 'item',
      id: 'copy-link',
      label: labels.copyLink,
      hint: labels.linkOpensFor,
      icon: Link2,
      onSelect: onCopyLink,
      testId: 'document-action-copy-link',
    })
  }
  if (offers('copyOriginPath') && onCopyOriginPath) {
    entries.push({
      type: 'item',
      id: 'copy-origin',
      label: labels.copyOriginPath,
      icon: FolderTree,
      onSelect: onCopyOriginPath,
      testId: 'document-action-copy-origin',
    })
  }

  if (offers('delete')) {
    pushSep()
    entries.push({
      type: 'item',
      id: 'delete',
      label: labels.delete,
      icon: Trash2,
      variant: 'destructive',
      shortcut: 'delete',
      onSelect: onDelete,
      testId: 'document-action-delete',
    })
  }

  return entries
}

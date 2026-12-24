'use client'

import { DocumentTagsDialog } from './document-tags-dialog'
import { useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { DeleteDocumentDialog } from './delete-document-dialog'
import { RenameDocumentDialog } from './rename-document-dialog'
import { findRovingItem, rovingItems, rovingKey } from '../../hooks/use-roving-focus'
import {
  documentActionEntries,
  offersKeyedAction,
  reingestOffer,
  type DocumentActionKind,
} from './action-entries'
import { useDocumentActions, type ActionableDocument, type DocumentActions } from './use-document-actions'
import { DOCUMENT_SCOPE_COPY, type DocumentScope } from './document-scope'
import { documentPathIn, sortedFolderDestinations, type FolderDestination, type PathFolder } from '../../lib/folder-path-label'
import { FolderPickerSheet } from '../folder-picker-sheet'
import { CopyPickerSheet } from '../copy-picker-sheet'
import { ShelfFolderPickerSheet } from '../shelf-folder-picker-sheet'
import { isPageFile } from '../../document-kind'
import type { CopyPlace } from '../../lib/copy-shelf'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import { ParentPageDialog } from '../../pages/components/parent-page-dialog'
import { usePageActions, type PageActionsHost } from '../../pages/hooks/use-page-actions'
import { typedTextSaved } from '../../pages/lib/open-pages'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { documentKey, type SelectionKey } from '../../lib/selection-key'
import { explorerLink } from '../../lib/explorer-link'

export type { DocumentActionKind }

const NO_ENTRIES: readonly ActionMenuEntry[] = []

const DEFAULT_ACTIONS: readonly DocumentActionKind[] = [
  'download',
  'downloadPdf',
  'rename',
  'move',
  'duplicate',
  'copyTo',
  'delete',
  'reingest',
]

export type MoveTargetFolder = PathFolder

export interface PageMenuHost extends PageActionsHost {
  readonly shelf: CopyTarget
}

export interface DocumentActionsMenuProps {
  document: ActionableDocument & { originPath?: string | null; tags?: readonly string[] | null; pageFacts?: PageShelfFacts | null }
  scope: DocumentScope
  onTagsUpdated?: (documentId: string, tags: string[]) => void
  actions?: readonly DocumentActionKind[]
  canManage?: boolean
  onRenamed?: (documentId: string, displayName: string | null) => void
  onDeleted?: (documentId: string) => void
  onReingested?: (documentId: string, status: string) => void
  onCancelled?: (documentId: string, status: string) => void
  folders?: readonly MoveTargetFolder[]
  destinations?: readonly FolderDestination[]
  onMoved?: (documentId: string, folderId: string | null) => void
  onCopy?: (keys: readonly SelectionKey[], folderId: string | null, folderName?: string, place?: CopyPlace) => unknown
  pages?: PageMenuHost
  /** Read for its folders when a move is asked for, where the host has none at hand. */
  shelf?: PageMenuHost['shelf']
  onOpen?: () => void
  onAsk?: () => void
  onSelectMode?: () => void
  onShowInFolder?: () => void
  extraEntries?: readonly ActionMenuEntry[]
  linkable?: boolean
  href?: string | null
  trigger?: ReactNode
  surface?: 'floating' | 'toolbar'
  align?: 'start' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
}

export function useDocumentActionMenu({
  document,
  scope,
  actions = DEFAULT_ACTIONS,
  canManage = true,
  onRenamed,
  onDeleted,
  onReingested,
  onCancelled,
  folders,
  destinations,
  onMoved,
  onCopy,
  pages,
  shelf,
  onOpen,
  onAsk,
  onSelectMode,
  onShowInFolder,
  extraEntries = NO_ENTRIES,
  linkable = false,
  href = null,
  onTagsUpdated,
  live = true,
  returnsFocusToObject = false,
  downloads,
}: Omit<DocumentActionsMenuProps, 'trigger' | 'align' | 'side'> & {
  live?: boolean
  returnsFocusToObject?: boolean
  /** The host's own actions, so a failed download shows where the host shows it. */
  downloads?: Pick<DocumentActions, 'download' | 'downloadPdf' | 'isDownloading'>
}) {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[scope])
  const filesT = useTranslations(filesCopy)
  const pagesT = useTranslations(pagesCopy)
  const [renameOpen, setRenameOpen] = useState(false)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [rereadOpen, setRereadOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [parentOpen, setParentOpen] = useState(false)
  const focusAnchors = useRef<HTMLElement[]>([])
  const remember = (): void => {
    focusAnchors.current = returnsFocusToObject ? objectAnchors('file', document.id) : []
  }
  const returnFocus = (event: Event): void => {
    const target = focusAnchors.current.find((element) => element.isConnected)
    if (!target) return
    event.preventDefault()
    target.focus()
  }
  const focusNeighbour = (): void => {
    if (window.document.activeElement === window.document.body) focusAnchors.current.find((element) => element.isConnected)?.focus()
  }
  const documentActions = useDocumentActions({
    document,
    scope,
    onRenamed,
    onDeleted,
    onReingested,
    onCancelled,
    onMoved,
    folderPath: (folderId, name) => documentPathIn(folders ?? [], folderId, name),
  })
  const fetching = downloads ?? documentActions
  const isPage = isPageFile(document)
  const page = isPage ? pages : undefined
  const shelfToRead = destinations || folders ? undefined : (page?.shelf ?? shelf)
  const parentPage = document.pageFacts?.parent ?? null
  const pageActions = usePageActions({ id: document.id, title: documentActions.name, parent: parentPage }, page)

  const binning = useRef(false)
  const binPage = async (): Promise<void> => {
    if (binning.current) return
    binning.current = true
    await typedTextSaved(document.id).catch(() => undefined)
    if (await documentActions.remove()) requestAnimationFrame(focusNeighbour)
    binning.current = false
  }
  const askToDelete = (): void => {
    remember()
    if (isPage && !documentActions.erases) void binPage()
    else setDeleteOpen(true)
  }
  const openByKey = (kind: 'rename' | 'delete'): boolean => {
    if (!offersKeyedAction(kind, actions, canManage)) return false
    if (kind === 'delete') {
      askToDelete()
      return true
    }
    remember()
    setRenameOpen(true)
    return true
  }

  if (!live) return { entries: NO_ENTRIES, dialogs: null, name: documentActions.name, openByKey }

  const copyOriginPath = (): void => {
    const path = document.originPath
    if (!path) return
    void navigator.clipboard
      ?.writeText(path)
      .then(() => toast.success(filesT('preview.originPathCopied')))
      .catch(() => toast.error(filesT('preview.originPathCopyFailed')))
  }

  const documentLink = (): string =>
    href
      ? new URL(href, window.location.origin).toString()
      : explorerLink(window.location.href, { folderId: document.folderId, documentId: document.id })
  const copyLink = (): void => {
    void navigator.clipboard
      ?.writeText(documentLink())
      .then(() => toast.success(filesT('preview.linkCopied')))
      .catch(() => toast.error(filesT('preview.linkCopyFailed')))
  }

  const ownEntries = documentActionEntries({
    document,
    labels: {
      readOnly: filesT('folders.access.readOnlyMenu'),
      open: t('actions.open'),
      ask: t('actions.ask'),
      select: t('actions.select'),
      download: t('actions.download'),
      downloadPdf: t('actions.downloadPdf'),
      rename: t('actions.rename'),
      move: t('actions.move'),
      moveIntoPage: pagesT('own.moveInto'),
      takeOutOfPage: parentPage ? pagesT('own.takeOut', { parent: parentPage.title }) : undefined,
      duplicate: filesT('actions.duplicate'),
      copyTo: filesT('actions.copyTo'),
      copyOriginPath: t('actions.copyOriginPath'),
      copyLink: t('actions.copyLink'),
      linkOpensFor: filesT(`actions.linkOpensFor.${scope}`),
      tags: filesT('actions.editTags'),
      openNewTab: t('actions.openNewTab'),
      showInFolder: filesT('actions.showInFolder'),
      delete: isPage && !documentActions.erases ? t('delete.confirmAction') : t('actions.delete'),
      reingest: t('actions.reingest'),
      reingesting: t('actions.reingesting'),
      cancel: t('actions.cancel'),
      cancelling: t('actions.cancelling'),
    },
    actions,
    canManage,
    folders,
    destinations,
    readsFoldersWhenAsked: shelfToRead !== undefined,
    isDownloading: fetching.isDownloading,
    isReingesting: documentActions.isReingesting,
    isCancelling: documentActions.isCancelling,
    isMoving: documentActions.isMoving,
    onOpen,
    onAsk,
    onSelect: onSelectMode,
    onShowInFolder,
    onPickMoveTarget: () => {
      remember()
      setMoveOpen(true)
    },
    onPickParentPage: page
      ? () => {
          remember()
          setParentOpen(true)
        }
      : undefined,
    onTakeOutOfPage: page && parentPage ? () => void pageActions.takeOut() : undefined,
    onDuplicate: page
      ? () => void pageActions.duplicate()
      : onCopy
        ? () => void onCopy([documentKey(document.id)], document.folderId ?? null)
        : undefined,
    onPickCopyTarget: onCopy
      ? () => {
          remember()
          setCopyOpen(true)
        }
      : undefined,
    onDownload: () => void fetching.download(),
    onDownloadPdf: () => void fetching.downloadPdf(),
    onRename: () => {
      remember()
      setRenameOpen(true)
    },
    onDelete: askToDelete,
    onReingest: () => {
      remember()
      if (reingestOffer(document) === 'reread') setRereadOpen(true)
      else void documentActions.reingest()
    },
    onCancel: () => void documentActions.cancel(),
    onCopyOriginPath: document.originPath ? copyOriginPath : undefined,
    onCopyLink: linkable ? copyLink : undefined,
    onEditTags: onTagsUpdated
      ? () => {
          remember()
          setTagsOpen(true)
        }
      : undefined,
    onOpenNewTab: linkable ? () => window.open(documentLink(), '_blank', 'noopener') : undefined,
  })
  const entries: readonly ActionMenuEntry[] =
    extraEntries.length > 0 && ownEntries.length > 0 ? [...ownEntries, { type: 'separator' }, ...extraEntries] : [...ownEntries, ...extraEntries]

  const moveSheet = {
    open: moveOpen,
    onOpenChange: setMoveOpen,
    title: filesT('picker.titleOne', { name: documentActions.name }),
    currentFolderId: document.folderId ?? null,
    pending: documentActions.isMoving,
    onCloseAutoFocus: returnFocus,
    onPick: (folderId: string | null, folderName: string) => {
      setMoveOpen(false)
      void documentActions.move(folderId, folderName)
    },
  }

  const dialogs = (
    <>
      {entries.some((entry) => entry.type === 'item' && entry.id === 'tags') && (
        <DocumentTagsDialog
          open={tagsOpen}
          onOpenChange={setTagsOpen}
          documentId={document.id}
          name={documentActions.name}
          tags={document.tags ?? []}
          onTagsUpdated={onTagsUpdated}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {entries.some((entry) => entry.type === 'item' && entry.id === 'move') &&
        (shelfToRead ? (
          <ShelfFolderPickerSheet {...moveSheet} shelf={shelfToRead} />
        ) : (
          <FolderPickerSheet {...moveSheet} destinations={destinations ?? sortedFolderDestinations(folders ?? [])} />
        ))}
      {page && entries.some((entry) => entry.type === 'item' && entry.id === 'moveIntoPage') && (
        <ParentPageDialog
          open={parentOpen}
          onOpenChange={setParentOpen}
          title={documentActions.name}
          shelf={page.shelf}
          except={new Set([document.id, ...(parentPage ? [parentPage.id] : [])])}
          onPick={(parent) => void pageActions.moveInto(parent)}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {onCopy && entries.some((entry) => entry.type === 'item' && entry.id === 'copyTo') && (
        <CopyPickerSheet
          open={copyOpen}
          onOpenChange={setCopyOpen}
          title={filesT('copyRun.titleOne', { name: documentActions.name })}
          description={filesT('copyRun.description')}
          destinations={destinations ?? sortedFolderDestinations(folders ?? [])}
          pagesOnly={isPage}
          onCloseAutoFocus={returnFocus}
          onPick={(folderId, folderName, place) => {
            setCopyOpen(false)
            void onCopy([documentKey(document.id)], folderId, folderName, place)
          }}
        />
      )}
      {entries.some((entry) => entry.type === 'item' && entry.id === 'rename') && (
        <RenameDocumentDialog
          open={renameOpen}
          onOpenChange={setRenameOpen}
          document={document}
          scope={scope}
          onRename={documentActions.rename}
          pending={documentActions.isRenaming}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {entries.some((entry) => entry.type === 'item' && entry.id === 'delete') && (
        <DeleteDocumentDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          scope={scope}
          actions={documentActions}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {entries.some((entry) => entry.type === 'item' && entry.id === 'reingest') && (
        <ConfirmDialog
          open={rereadOpen}
          onOpenChange={setRereadOpen}
          title={t('actions.reingestConfirmTitle', { name: documentActions.name })}
          description={t('actions.reingestConfirmDescription')}
          confirmLabel={
            documentActions.isReingesting ? t('actions.reingesting') : t('actions.reingestConfirmAction')
          }
          cancelLabel={t('delete.cancel')}
          pending={documentActions.isReingesting}
          tone="default"
          confirmTestId="document-reingest-confirm"
          onCloseAutoFocus={returnFocus}
          onConfirm={async () => {
            await documentActions.reingest()
            setRereadOpen(false)
          }}
        />
      )}
    </>
  )

  return { entries, dialogs, name: documentActions.name, openByKey }
}

export function objectAnchors(kind: 'file' | 'folder', id: string): HTMLElement[] {
  const self = findRovingItem(rovingKey(kind, id))
  if (!self) return []
  const area = self.parentElement?.closest('[data-testid="roving-grid"], tbody') ?? self.ownerDocument
  const items = rovingItems(area)
  const index = items.indexOf(self)
  return [self, items[index + 1], items[index - 1]].filter((item): item is HTMLElement => item !== undefined)
}

export type DocumentActionMenu = ReturnType<typeof useDocumentActionMenu>

export function DocumentActionsMenu({ trigger, surface = 'floating', align = 'end', side = 'bottom', ...props }: DocumentActionsMenuProps): ReactNode {
  const menu = useDocumentActionMenu(props)
  return <DocumentActionsDropdown menu={menu} scope={props.scope} trigger={trigger} surface={surface} align={align} side={side} />
}

/** ⋯ for a menu its owner built once, so a right-click can hold the same entries. */
export function DocumentActionsDropdown({
  menu: { entries, dialogs, name },
  scope,
  trigger,
  surface = 'floating',
  align = 'end',
  side = 'bottom',
}: Pick<DocumentActionsMenuProps, 'scope' | 'trigger' | 'surface' | 'align' | 'side'> & { menu: DocumentActionMenu }): ReactNode {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[scope])
  if (entries.length === 0) return null
  return (
    <>
      <ActionMenu
        mode="dropdown"
        entries={entries}
        align={align}
        side={side}
        trigger={
          trigger ?? (
            <Button
              type="button"
              variant={surface === 'toolbar' ? 'secondary' : 'ghost'}
              size="icon"
              className={cn(
                'size-8 shrink-0',
                surface === 'floating' && 'bg-background/85 rounded-full backdrop-blur-sm',
                surface === 'toolbar' && 'pointer-coarse:size-11',
              )}
              aria-label={t('actions.label', { name })}
              title={t('actions.menuLabel')}
              data-testid="document-actions-trigger"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          )
        }
      />
      {dialogs}
    </>
  )
}

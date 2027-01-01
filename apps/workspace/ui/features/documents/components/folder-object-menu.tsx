'use client'

import { createContext, useContext, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { ActionMenu } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { folderActionEntries } from './folder-action-entries'
import { useZipDownloadContext } from '../hooks/use-zip-download'
import { useNewPageInFolder } from '../hooks/use-new-page'
import { useUploadInto } from '../hooks/use-upload-into'
import { FolderPickerSheet } from './folder-picker-sheet'
import { CopyPickerSheet } from './copy-picker-sheet'
import type { CopyPlace } from '../lib/copy-shelf'
import { outsideOf } from './selection-group'
import { sortedFolderDestinations, type PathFolder } from '../lib/folder-path-label'
import { useSelectionMenuOf } from './document-actions'
import { objectAnchors } from './document-actions/document-actions-menu'
import { itemKeyAction } from '../lib/item-keys'
import { folderKey } from '../lib/selection-key'
import { isRovingItem, rovingKey, useRovingStop } from '../hooks/use-roving-focus'
import { copyExplorerLink, openExplorerTab } from '../lib/explorer-link'

const TriggerContext = createContext<ReactNode>(null)

export function FolderActionsTrigger(): ReactNode {
  return useContext(TriggerContext)
}

export interface FolderObjectMenuProps {
  asChild?: boolean
  folder: PathFolder
  folders: readonly PathFolder[]
  canAcceptMove?: (targetFolderId: string | null) => boolean
  onOpen: () => void
  onNewInside?: () => void
  onRename: () => void
  onDescribe?: () => void
  onMove?: (parentId: string | null, parentName: string) => void
  onAccess?: () => void
  onDelete: () => void
  onCopy?: (parentId: string | null, parentName?: string, place?: CopyPlace) => void
  readOnly?: boolean
  children: ReactNode
}

export function FolderObjectMenu({
  folder,
  folders,
  canAcceptMove,
  onOpen,
  onNewInside,
  onRename,
  onDescribe,
  onMove,
  onAccess,
  onDelete,
  onCopy,
  readOnly = false,
  asChild = false,
  children,
}: FolderObjectMenuProps): ReactNode {
  const t = useTranslations(filesCopy)
  const [moveOpen, setMoveOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const focusAnchors = useRef<HTMLElement[]>([])
  const returnFocus = (event: Event): void => {
    const target = focusAnchors.current.find((element) => element.isConnected)
    if (!target) return
    event.preventDefault()
    target.focus()
  }
  const zip = useZipDownloadContext()
  const uploadInto = useUploadInto()
  const newPage = useNewPageInFolder()
  const pickerDestinations = useMemo(
    () =>
      moveOpen ? sortedFolderDestinations(folders).filter(({ folder: dest }) => dest.id !== folder.id) : [],
    [moveOpen, folders, folder.id]
  )
  const copyDestinations = useMemo(
    () => (copyOpen ? outsideOf(sortedFolderDestinations(folders), [folder.id]) : []),
    [copyOpen, folders, folder.id]
  )
  const entries = useMemo(() => {
    const openPicker = (open: (next: boolean) => void) => () => {
      focusAnchors.current = objectAnchors('folder', folder.id)
      open(true)
    }
    return folderActionEntries({
      folder,
      labels: {
        open: t('folders.open'),
        newInside: t('folders.newInside'),
        newPageInside: t('folders.newPageInside'),
        rename: t('folders.rename'),
        move: t('folders.move'),
        delete: t('folders.delete'),
        access: t('folders.access.menu'),
        describe: t('folders.describe'),
        readOnly: t('folders.access.readOnlyMenu'),
        downloadZip: t('zipDownload.action'),
        uploadInto: t('folders.uploadInto'),
        duplicate: t('actions.duplicate'),
        copyTo: t('actions.copyTo'),
        copyLink: t('actions.copyLink'),
        linkOpensFor: t('actions.linkOpensFor.folder'),
        openNewTab: t('actions.openNewTab'),
      },
      folders,
      isCreatingPage: newPage?.creating,
      onOpen,
      onNewPageInside: newPage ? () => void newPage.create({ folderId: folder.id }) : undefined,
      onNewInside,
      onRename,
      onDescribe,
      onMove,
      onPickMoveTarget: openPicker(setMoveOpen),
      onAccess,
      onDelete,
      onDownloadZip: zip ? () => zip.downloadFolder(folder.id) : undefined,
      onUploadInto: uploadInto ? () => uploadInto(folder.id) : undefined,
      onDuplicate: onCopy ? () => onCopy(folder.parentId ?? null) : undefined,
      onPickCopyTarget: onCopy ? openPicker(setCopyOpen) : undefined,
      onCopyLink: () =>
        void copyExplorerLink({ folderId: folder.id }).then(
          () => toast.success(t('preview.linkCopied')),
          () => toast.error(t('preview.linkCopyFailed'))
        ),
      onOpenNewTab: () => openExplorerTab({ folderId: folder.id }),
      readOnly,
    })
  }, [
    zip,
    uploadInto,
    newPage,
    readOnly,
    folder,
    folders,
    onOpen,
    onNewInside,
    onRename,
    onDescribe,
    onMove,
    onAccess,
    onDelete,
    onCopy,
    t,
  ])

  const selectionMenu = useSelectionMenuOf(folderKey(folder.id))
  const contextEntries = selectionMenu.entries ?? entries

  const rovingStop = useRovingStop(rovingKey('folder', folder.id))
  const trigger = (
    <ActionMenu
      mode="dropdown"
      subject={folder.name}
      entries={entries}
      trigger={
        <button
          type="button"
          {...rovingStop}
          aria-label={t('folders.actionsFor', { name: folder.name })}
          title={t('folders.actions')}
          className="hover:bg-hover focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-full transition-opacity duration-snap ease-out focus-visible:opacity-100 focus-visible:ring-2 pointer-coarse:size-11 pointer-coarse:opacity-100 motion-reduce:transition-none md:opacity-0 md:group-hover:opacity-100 data-[state=open]:opacity-100"
          data-testid={`folder-actions-${folder.id}`}
        >
          <MoreHorizontal className="size-3.5" aria-hidden />
        </button>
      }
    />
  )

  const onObjectKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (readOnly || selectionMenu.isManySelected() || event.defaultPrevented) return
    if (!isRovingItem(event.target)) return
    const action = itemKeyAction(event)
    if (!action) return
    if (action === 'rename') onRename()
    else onDelete()
    event.preventDefault()
  }

  return (
    <TriggerContext.Provider value={trigger}>
      <ActionMenu mode="context" subject={folder.name} entries={contextEntries} asChild={asChild}>
        {asChild ? <Slot onKeyDown={onObjectKeyDown}>{children}</Slot> : <div className="contents" onKeyDown={onObjectKeyDown}>{children}</div>}
      </ActionMenu>
      {onMove && (
        <FolderPickerSheet
          open={moveOpen}
          onOpenChange={setMoveOpen}
          title={t('picker.titleOne', { name: folder.name })}
          destinations={pickerDestinations}
          currentFolderId={folder.parentId ?? null}
          canPick={canAcceptMove}
          onCloseAutoFocus={returnFocus}
          onPick={(parentId, parentName) => {
            setMoveOpen(false)
            onMove?.(parentId, parentName)
          }}
        />
      )}
      {onCopy && (
        <CopyPickerSheet
          open={copyOpen}
          onOpenChange={setCopyOpen}
          title={t('copyRun.titleOne', { name: folder.name })}
          description={t('copyRun.description')}
          destinations={copyDestinations}
          pagesOnly={false}
          onCloseAutoFocus={returnFocus}
          onPick={(parentId, parentName, place) => {
            setCopyOpen(false)
            onCopy(parentId, parentName, place)
          }}
        />
      )}
    </TriggerContext.Provider>
  )
}

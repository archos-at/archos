'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Folder } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group'
import { Item } from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { ProjectSectionTabActions, useSectionTabActionsSlot } from '@/components/shell/project-section-frame'
import { NewFolderDialog } from './new-folder-dialog'
import { FolderPlaceInHeader, folderPath } from './folder-trail'
import { FolderName } from './file-name'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { findRovingItem, rovingKey } from '../hooks/use-roving-focus'
import { useFolderDragProps, useFolderDropTarget, type DropDocuments, type FileDropAim } from '../hooks/use-document-drag'
import { folderKey, type SelectionKey } from '../lib/selection-key'
import { SelectionMark } from './selection-mark'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FOLDER_SHEET, FOLDER_WELL, FolderCardFrame } from './folder-card-frame'
import { FileTileBody, TileShell } from './file-tile'
import { FolderAccessMark, FolderReadOnlyBadge, useFolderOwnAccessLabel } from './folder-access-mark'
import { FolderReadState } from './folder-read-state'
import { FolderPlace } from './folder-place'
import type { KnowledgeTally } from '../lib/folder-knowledge'
import type { FolderItem } from './project-file-workspace'

export interface FolderNavProps {
  folders: FolderItem[]
  currentFolderId: string | null
  onNavigate: (id: string | null) => void
  onCreateFolder: (name: string, parentId?: string) => Promise<boolean>
  onRenameFolder: (folderId: string, name: string) => Promise<boolean>
  onDeleteFolder: (folderId: string) => Promise<boolean>
}

export function FolderBreadcrumbRow({
  folders,
  currentFolderId,
  onNavigate,
  onCreateFolder,
  children,
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  readOnly = false,
  onDropFiles,
  onFileAim,
  mayWriteAt,
  itemCount,
  searching = false,
  newFolderLabel,
}: Pick<FolderNavProps, 'folders' | 'currentFolderId' | 'onNavigate'> & {
  newFolderLabel?: string
  searching?: boolean
  itemCount?: number
  onCreateFolder?: FolderNavProps['onCreateFolder']
  children?: ReactNode
  readOnly?: boolean
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  canAcceptFolder?: (draggedFolderId: string, targetFolderId: string | null) => boolean | string
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  mayWriteAt?: (folderId: string | null) => boolean
}): JSX.Element | null {
  const path = useMemo(() => folderPath(folders, currentFolderId), [folders, currentFolderId])
  const crumb = (folderId: string | null, label: string, children: ReactNode) => (
    <CrumbDropTarget
      folderId={folderId}
      label={label}
      writable={mayWriteAt?.(folderId) ?? true}
      onDropDocument={onDropDocument}
      onDropFolder={onDropFolder}
      canAcceptFolder={canAcceptFolder}
      onDropFiles={onDropFiles}
      onFileAim={onFileAim}
      onSpringOpen={() => onNavigate(folderId)}
    >
      {children}
    </CrumbDropTarget>
  )

  const tabSlot = useSectionTabActionsSlot()
  const folderInMenu = !readOnly && onCreateFolder !== undefined
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const openNewFolder = useCallback(() => setNewFolderOpen(true), [])
  const inRow = tabSlot ? (
    <>
      <ProjectSectionTabActions newFolder={folderInMenu ? openNewFolder : undefined}>
        {children}
        {readOnly && <FolderReadOnlyBadge testId="folder-level-read-only" />}
      </ProjectSectionTabActions>
      {folderInMenu && (
        <NewFolderDialog open={newFolderOpen} onOpenChange={setNewFolderOpen} onCreate={(name) => onCreateFolder(name, currentFolderId ?? undefined)} label={newFolderLabel} />
      )}
    </>
  ) : null

  if (path.length === 0 || searching) return inRow
  return (
    <>
      <FolderPlaceInHeader path={path} onNavigate={onNavigate} itemCount={itemCount} wrapStep={(folderId, label, step) => crumb(folderId, label, step)} />
      {inRow}
    </>
  )
}

export interface FolderTileProps {
  folder: FolderItem
  /** Undefined until the shelf has been counted: then neither the count nor the date is shown. */
  itemCount: number | undefined
  lastModified?: string | null
  knowledge?: KnowledgeTally
  onOpen: (id: string) => void
  onRenameFolder: FolderNavProps['onRenameFolder']
  actions: ReactNode
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  canAcceptFolder?: (draggedFolderId: string, targetFolderId: string | null) => boolean | string
  readOnly?: boolean
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  selection?: { checked: boolean; onToggle: (key: SelectionKey) => void }
  where?: string
}

export type DropFilesInFolder = (
  files: File[],
  info: { truncated: boolean; unreadable: number },
  folderId: string | null
) => void

export function dropRing(drop: { isOver: boolean; refuses: boolean }, inset = false): string | false {
  if (drop.refuses) return cn('ring-destructive ring-2', inset && 'ring-inset')
  return drop.isOver && cn('bg-accent ring-ring ring-2', inset && 'ring-inset')
}

function CrumbDropTarget({
  folderId,
  label,
  writable,
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  onDropFiles,
  onFileAim,
  onSpringOpen,
  children,
}: {
  folderId: string | null
  label: string
  onSpringOpen?: () => void
  writable: boolean
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  canAcceptFolder?: (draggedFolderId: string, targetFolderId: string | null) => boolean | string
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const drop = useFolderDropTarget({
    folderId,
    onDropDocument: onDropDocument ?? (() => {}),
    onDropFolder,
    canAcceptFolder,
    disabled: !onDropDocument && !onDropFolder,
    onDropFiles,
    refusal: writable ? null : t('workspace.dropRefusedFolder', { name: label }),
    onFileAim,
    onSpringOpen,
  })
  return (
    <span
      className={cn('inline-flex rounded-control transition-colors', dropRing(drop))}
      data-drop-over={drop.isOver ? '' : undefined}
      data-testid={`crumb-drop-${folderId ?? 'root'}`}
      {...drop.dropProps}
    >
      {children}
    </span>
  )
}

export function useFolderLabels(folder: FolderItem, readOnly = false, where?: string): { openLabel: string; lockLabel: string | null; title: string } {
  const t = useTranslations(filesCopy)
  const ownAccessLabel = useFolderOwnAccessLabel()
  const lockLabel = folder.ownAccess ? ownAccessLabel(folder.ownAccess) : null
  return {
    lockLabel,
    title: [folder.name, where, lockLabel, readOnly && t('folders.access.readOnlyHint'), folder.description].filter(Boolean).join(CLAUSE_JOIN),
    openLabel: lockLabel
      ? t('folders.access.openRestricted', { name: folder.name, access: lockLabel })
      : t('folders.openFolder', { name: folder.name }),
  }
}

export function FolderNameEditor({
  folder,
  onRenameFolder,
  onDone,
  className,
}: {
  folder: FolderItem
  onRenameFolder: FolderNavProps['onRenameFolder']
  onDone: () => void
  className?: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [value, setValue] = useState(folder.name)
  const [isRenaming, setIsRenaming] = useState(false)
  const endedByKey = useRef(false)
  useEffect(
    () => () => {
      if (endedByKey.current) requestAnimationFrame(() => findRovingItem(rovingKey('folder', folder.id))?.focus())
    },
    [folder.id]
  )

  const commit = async (): Promise<void> => {
    const name = value.trim()
    if (isRenaming) return
    if (!name || name === folder.name) {
      onDone()
      return
    }
    setIsRenaming(true)
    const ok = await onRenameFolder(folder.id, name)
    setIsRenaming(false)
    if (ok) onDone()
  }

  return (
    <InputGroup className={className}>
      <InputGroupAddon align="start" className="left-2">
        <Folder aria-hidden />
      </InputGroupAddon>
      <Input
        autoFocus
        value={value}
        disabled={isRenaming}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          endedByKey.current = true
          if (event.key === 'Enter') void commit()
          else onDone()
        }}
        aria-label={t('folders.renameLabel', { name: folder.name })}
        aria-busy={isRenaming}
        className="h-8 rounded-control pl-8 pr-8 text-sm"
        data-testid={`folder-rename-input-${folder.id}`}
      />
      {isRenaming && (
        <InputGroupAddon align="end">
          <Spinner size="sm" label={t('folders.renaming')} />
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}


export function FolderCard({
  folder,
  itemCount,
  knowledge,
  onOpen,
  onRenameFolder,
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  actions,
  editing,
  onEditingChange,
  readOnly = false,
  onDropFiles,
  onFileAim,
  selection,
  where,
}: FolderTileProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const { openLabel, lockLabel, title } = useFolderLabels(folder, readOnly, where)
  const drop = useFolderDropTarget({
    folderId: folder.id,
    onDropDocument: onDropDocument ?? (() => {}),
    onDropFolder,
    canAcceptFolder,
    disabled: !onDropDocument && !onDropFolder,
    onDropFiles,
    refusal: readOnly ? t('workspace.dropRefusedFolder', { name: folder.name }) : null,
    onFileAim,
    onSpringOpen: () => onOpen(folder.id),
  })
  const dragProps = useFolderDragProps(folder.id, folder.parentId ?? null, Boolean(onDropFolder) && !readOnly && !editing)
  const open = selection ? () => selection.onToggle(folderKey(folder.id)) : () => onOpen(folder.id)

  return (
    <TileShell
      interactive
      data-folder-tile=""
      className={cn('group [contain-intrinsic-block-size:auto_56px] phone:[contain-intrinsic-block-size:auto_48px]', selection?.checked && 'bg-selected', dropRing(drop))}
      data-testid={`folder-card-${folder.id}`}
      data-select-key={folderKey(folder.id)}
      data-drop-over={drop.isOver ? '' : undefined}
      {...dragProps}
      {...drop.dropProps}
    >
      {selection && <SelectionMark checked={selection.checked} testId="folder-card-check" className="right-3.5 top-1/2 -translate-y-1/2" />}
      {/*
        THE NAME FIELD IS NEVER INSIDE THE OPEN BUTTON.

        It was, and every click into the field to place the caret bubbled to
        the button and opened the folder (#1055). An <input> inside a <button>
        is invalid HTML besides. While renaming, the same body renders in a
        plain wrapper and nothing on the tile opens the folder; the list row
        swaps its whole content for the editor for the same reason.
      */}
      <FolderCardFrame
        folderId={folder.id}
        name={folder.name}
        editing={editing}
        onOpen={open}
        openLabel={openLabel}
        title={title}
        pressed={selection?.checked}
      >
        {/* 56px, 48px on a phone where it stands one to a row, radius 10, elevation 1, a chevron at its end (the ⋯ comes
            in left of it): a sheet that opens, not a press. One line for the name, cut at its end with the whole name as its title: a name of three
            lines made its row 138px beside rows of 82 (finding 6), and a folder's start is what tells it apart. */}
        <FileTileBody className="flex h-14 min-w-0 flex-1 items-center gap-3 py-2 pl-3 pr-3 phone:h-12 phone:gap-2.5 phone:pr-10">
          {/* One glyph, still: what says „this opens“ is the sheet's own fill under the pointer and the cursor (#1055's tile notes). */}
          <span className={FOLDER_WELL}>
            <Folder className="size-[18px] text-muted-foreground" strokeWidth={1.6} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            {editing ? (
              <FolderNameEditor folder={folder} onRenameFolder={onRenameFolder} onDone={() => onEditingChange(false)} />
            ) : (
              <div className="flex min-w-0 items-center gap-1.5">
                {lockLabel && <FolderAccessMark label={lockLabel} testId={`folder-lock-${folder.id}`} />}
                <FolderName text={folder.name} className="text-name text-foreground" />
                {readOnly && <FolderReadOnlyBadge testId={`folder-read-only-${folder.id}`} />}
              </div>
            )}
            {/* What it holds, only what departs from „all read“ (the normal case is quiet), and what belongs in it in the
                folder owner's words, cut on this line with the whole of it as its title: a line of its own grew the card. */}
            {!editing && (
              <p className="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-1.5 text-xs tabular-nums">
                {where && <FolderPlace place={where} className="shrink" testId="folder-card-where" />}
                {itemCount === undefined ? (
                  <span className="w-[10ch] shrink-0">{'\u00a0'}</span>
                ) : (
                  <span className="shrink-0">{where ? `· ${t('folders.items', { count: itemCount })}` : t('folders.items', { count: itemCount })}</span>
                )}
                <FolderReadState tally={knowledge} exceptionsOnly className="min-w-0" />
                {folder.description && (
                  <span className="min-w-0 truncate" title={folder.description} data-testid={`folder-description-${folder.id}`}>
                    · {folder.description}
                  </span>
                )}
              </p>
            )}
          </div>
          {!editing && <ChevronRight className={cn('text-muted-foreground ml-7 size-4 shrink-0 phone:hidden', selection && 'invisible')} aria-hidden data-slot="folder-opens" />}
        </FileTileBody>
      </FolderCardFrame>
      {/* Its ⋯ left of the chevron under the pointer; on a phone, which has no pointer and no chevron, always, at the
          sheet's end (a 44px target): the long press alone hid every folder's menu (review of 2026-11-10, finding 19). */}
      <div
        className="absolute right-8 top-1/2 z-[1] -translate-y-1/2 phone:right-1.5 pointer-coarse:opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=open]]:opacity-100 transition-opacity duration-quick ease-out motion-reduce:transition-none"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {selection ? null : actions}
      </div>
    </TileShell>
  )
}

export function FolderCardSkeleton(): JSX.Element {
  return (
    <TileShell interactive={false} data-folder-tile="" data-testid="folder-card-skeleton" className="[contain-intrinsic-block-size:auto_56px] phone:[contain-intrinsic-block-size:auto_48px]">
      <FileTileBody className={cn(FOLDER_SHEET, 'flex h-14 flex-1 items-center gap-3 py-2 pl-3 pr-2.5 phone:h-12')}>
        <span className={FOLDER_WELL}>
          <Folder className="size-[18px] text-muted-foreground/30" strokeWidth={1.6} aria-hidden />
        </span>
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-12" />
        </div>
      </FileTileBody>
    </TileShell>
  )
}

export function FolderRowSkeleton(): JSX.Element {
  return (
    <Item className="h-14 w-full gap-2 px-2 py-0 @xl/filelist:h-10" data-testid="folder-row-skeleton">
      <span className="flex w-8 shrink-0 items-center">
        <Folder className="text-muted-foreground/40 size-4" aria-hidden />
      </span>
      <Skeleton className="h-3.5 w-40" />
      <Skeleton className="h-3.5 w-8 rounded-full" />
    </Item>
  )
}

'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRight, Folder, Layers } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useFolderDropTarget, type DropDocuments, type FileDropAim } from '../hooks/use-document-drag'
import { useFolderDropRules } from '../hooks/use-folder-drop-rules'
import { useFolderTreeExpansion } from '../hooks/use-folder-tree-state'
import { typingInto } from '../hooks/use-selection-gestures'
import { mayWriteAt, type FolderNavigation } from '../lib/file-browser-contract'
import { folderChildren, folderTreeMoveOf, folderTreeRows, folderTreeStep, type FolderTreeRow } from '../lib/folder-tree-rows'
import { FolderNavMenu } from './folder-nav-menu'
import { FolderNameEditor, dropRing, type DropFilesInFolder } from './folder-navigation'
import { NewFolderDialog } from './new-folder-dialog'

export interface FolderTreeProps {
  folderNav: FolderNavigation
  shelfKey: string
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
}

const ROOT_KEY = 'root'

const keyOf = (id: string | null): string => id ?? ROOT_KEY

export function FolderTree({ folderNav, shelfKey, onDropDocument, onDropFolder, onDropFiles, onFileAim }: FolderTreeProps) {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const { folders, currentFolderId, onNavigate } = folderNav
  const children = useMemo(() => folderChildren(folders, locale), [folders, locale])
  const expansion = useFolderTreeExpansion(shelfKey, folders, currentFolderId)
  const rows = useMemo(() => folderTreeRows(children, expansion.expanded), [children, expansion.expanded])
  const rules = useFolderDropRules(folderNav)
  const [focusedId, setFocusedId] = useState<string | null>(currentFolderId)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [createIn, setCreateIn] = useState<string | undefined>(undefined)
  const treeRef = useRef<HTMLDivElement>(null)

  useEffect(() => setFocusedId(currentFolderId), [currentFolderId])
  const visible = (id: string | null) => rows.some((row) => row.id === id)
  const tabStop = visible(focusedId) ? focusedId : visible(currentFolderId) ? currentFolderId : null

  const focusRow = (id: string | null) => {
    setFocusedId(id)
    treeRef.current?.querySelector<HTMLElement>(`[data-tree-key="${CSS.escape(keyOf(id))}"]`)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || typingInto(event.target) || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onNavigate(tabStop)
      return
    }
    const move = folderTreeMoveOf(event.key)
    if (!move) return
    event.preventDefault()
    const step = folderTreeStep(rows, tabStop, move)
    if (!step) return
    if ('expand' in step) expansion.expand(step.expand)
    else if ('collapse' in step) expansion.collapse(step.collapse)
    else focusRow(step.focus)
  }

  const row = (entry: FolderTreeRow): ReactNode => {
    const node = (
      <FolderTreeItem
        key={keyOf(entry.id)}
        row={entry}
        label={entry.folder?.name ?? t('folders.allFiles')}
        current={entry.id === currentFolderId}
        tabStop={entry.id === tabStop}
        editing={entry.folder !== null && editingId === entry.id}
        writable={mayWriteAt(folderNav, entry.id)}
        onOpen={() => onNavigate(entry.id)}
        onFocus={() => setFocusedId(entry.id)}
        onToggle={() => entry.id !== null && expansion.toggle(entry.id)}
        onSpringOpen={entry.id !== null && entry.hasChildren && !entry.expanded ? () => expansion.expand(entry.id!) : undefined}
        onDropDocument={onDropDocument}
        onDropFolder={onDropFolder}
        canAcceptFolder={rules.canAcceptFolder}
        onDropFiles={onDropFiles}
        onFileAim={onFileAim}
        rename={entry.folder ? { folder: entry.folder, onRenameFolder: folderNav.onRenameFolder, onDone: () => setEditingId(null) } : undefined}
      />
    )
    if (!entry.folder || editingId === entry.id) return node
    const folder = entry.folder
    return (
      <FolderNavMenu
        key={keyOf(entry.id)}
        folder={folder}
        folderNav={folderNav}
        canMoveFolderTo={rules.canMoveFolderTo}
        onMoveFolder={onDropFolder}
        onOpen={() => onNavigate(folder.id)}
        onNewInside={() => setCreateIn(folder.id)}
        onRename={() => setEditingId(folder.id)}
        asChild
      >
        {node}
      </FolderNavMenu>
    )
  }

  return (
    <>
      <div ref={treeRef} role="tree" aria-label={t('folders.heading')} onKeyDown={onKeyDown} className="flex flex-col gap-px" data-testid="folder-tree">
        {rows.map(row)}
      </div>
      {!folderNav.readOnly && (
        <NewFolderDialog
          open={createIn !== undefined}
          onOpenChange={(open) => !open && setCreateIn(undefined)}
          onCreate={(name) => folderNav.onCreateFolder(name, createIn)}
        />
      )}
    </>
  )
}

interface FolderTreeItemProps {
  row: FolderTreeRow
  label: string
  current: boolean
  tabStop: boolean
  editing: boolean
  writable: boolean
  onOpen: () => void
  onFocus: () => void
  onToggle: () => void
  onSpringOpen?: () => void
  onDropDocument?: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  canAcceptFolder: (draggedFolderId: string, targetFolderId: string | null) => boolean | string
  onDropFiles?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  rename?: Parameters<typeof FolderNameEditor>[0]
}

const ROW =
  'relative flex h-8 min-w-0 cursor-pointer select-none items-center gap-1.5 rounded-control pr-2 text-[13px] transition-colors duration-quick ease-out motion-reduce:transition-none pointer-coarse:h-11'

function FolderTreeItem({
  row,
  label,
  current,
  tabStop,
  editing,
  writable,
  onOpen,
  onFocus,
  onToggle,
  onSpringOpen,
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  onDropFiles,
  onFileAim,
  rename,
  ...menuProps
}: FolderTreeItemProps) {
  const t = useTranslations(filesCopy)
  const drop = useFolderDropTarget({
    folderId: row.id,
    onDropDocument: onDropDocument ?? (() => {}),
    onDropFolder,
    canAcceptFolder,
    disabled: !onDropDocument && !onDropFolder,
    onDropFiles,
    refusal: writable ? null : t('workspace.dropRefusedFolder', { name: label }),
    onFileAim,
    onSpringOpen,
  })
  const Glyph = row.id === null ? Layers : Folder
  return (
    <div
      {...menuProps}
      role="treeitem"
      aria-level={row.level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      aria-selected={current}
      aria-current={current ? 'page' : undefined}
      tabIndex={tabStop ? 0 : -1}
      data-tree-key={keyOf(row.id)}
      data-focus-inset=""
      data-drop-over={drop.isOver ? '' : undefined}
      data-attr="files-tree-open"
      data-testid={`folder-tree-row-${keyOf(row.id)}`}
      title={label}
      onClick={editing ? undefined : onOpen}
      onFocus={(event) => event.target === event.currentTarget && onFocus()}
      className={cn(
        ROW,
        current ? 'bg-selected text-foreground font-medium' : 'text-muted-foreground hover:bg-hover hover:text-foreground',
        dropRing(drop, true)
      )}
      style={{ paddingInlineStart: `${(row.level - 1) * 14 + 4}px` }}
      {...drop.dropProps}
    >
      <span
        aria-hidden
        data-attr="files-tree-expand"
        className={cn('text-muted-foreground flex size-5 shrink-0 items-center pointer-coarse:size-11 justify-center rounded-inline', row.id !== null && row.hasChildren ? 'hover:text-foreground' : 'invisible')}
        onClick={(event) => {
          event.stopPropagation()
          onToggle()
        }}
      >
        <ChevronRight className={cn('size-3.5 transition-transform duration-quick ease-out motion-reduce:transition-none', row.expanded && 'rotate-90')} />
      </span>
      <Glyph className="size-4 shrink-0" strokeWidth={1.6} aria-hidden />
      {editing && rename ? (
        <FolderNameEditor {...rename} className="min-w-0 flex-1" />
      ) : (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      )}
    </div>
  )
}

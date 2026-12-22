'use client'

import type { ComponentPropsWithRef, JSX, KeyboardEvent } from 'react'
import { useContext, useState } from 'react'
import { Folder } from 'lucide-react'
import { motion } from '@/components/motion'
import { TABLE_ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { TableCell, TableRow } from '@/components/ui/table'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { useFolderDragProps, useFolderDropTarget } from '../hooks/use-document-drag'
import { Checkbox } from '@/components/ui/checkbox'
import { folderKey } from '../lib/selection-key'
import { FolderName } from './file-name'
import { FILE_LIST_APPROVAL_CELL, FILE_LIST_CELL, FILE_LIST_DATE_CELL, FILE_LIST_INDEX_CELL, FILE_LIST_META_LINE, FILE_LIST_PLACE_WIDTH, FILE_LIST_RESPONSIBLE_CELL, FILE_LIST_SIZE_CELL, FileListLayoutContext } from './file-list-layout'
import { FolderPlace } from './folder-place'
import { CLAUSE_JOIN, formatRelativeTime } from '@/lib/format'
import { FolderAccessMark, FolderReadOnlyBadge } from './folder-access-mark'
import { FolderActionsMenu, FolderNameEditor, dropRing, useFolderLabels, type FolderTileProps } from './folder-navigation'
import { FolderReadState } from './folder-read-state'
import { rovingKey, useRovingItem } from '../hooks/use-roving-focus'
import { opensInNewTabOnMiddleClick } from '../lib/explorer-link'

export function FolderRow({
  folder,
  itemCount,
  lastModified,
  knowledge,
  onOpen,
  onRenameFolder,
  onDeleteFolder,
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  actions,
  editing: editingProp,
  onEditingChange,
  readOnly = false,
  onDropFiles,
  onFileAim,
  selection: selectionOfRow,
  where,
  ...rowProps
}: FolderTileProps & Omit<ComponentPropsWithRef<typeof TableRow>, 'children'>): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const layout = useContext(FileListLayoutContext)
  const selection = layout.picking ? selectionOfRow : undefined
  const { openLabel, lockLabel, title } = useFolderLabels(folder, readOnly)
  const [uncontrolledEditing, setUncontrolledEditing] = useState(false)
  const editing = editingProp ?? uncontrolledEditing
  const setEditing = onEditingChange ?? setUncontrolledEditing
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
  const open = () => (selection ? selection.onToggle(folderKey(folder.id)) : onOpen(folder.id))
  const counted = itemCount !== undefined
  const changedAt = counted ? (lastModified ?? folder.createdAt ?? null) : null
  const count = counted ? t('folders.items', { count: itemCount }) : null

  const roving = useRovingItem(rovingKey('folder', folder.id), folder.name)
  const openOnEnter = (event: KeyboardEvent<HTMLTableRowElement>) => {
    rowProps.onKeyDown?.(event)
    if (event.defaultPrevented || event.target !== event.currentTarget || editing || event.key !== 'Enter') return
    event.preventDefault()
    open()
  }

  const empty = (className: string) => <TableCell className={cn(className, FILE_LIST_CELL)} />

  return (
    <TableRow
      {...rowProps}
      {...roving}
      onKeyDown={openOnEnter}
      data-row
      data-testid={`folder-row-${folder.id}`}
      data-select-key={folderKey(folder.id)}
      data-state={selection?.checked ? 'selected' : undefined}
      aria-selected={selection ? selection.checked : undefined}
      data-drop-over={drop.isOver ? '' : undefined}
      className={cn('group group/row border-b-0 [--row-end:8px] [--row-lead:50px] focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50', selection?.checked ? 'bg-selected hover:bg-selected data-[state=selected]:bg-selected' : 'hover:bg-hover', TABLE_ROW_HAIRLINE, dropRing(drop, true), rowProps.className)}
      {...dragProps}
      {...drop.dropProps}
    >
      {layout.picking && (
        <TableCell className="w-11 p-0 text-center" data-row-skip data-testid="folder-list-check-cell" onClick={(event) => event.stopPropagation()}>
          {selection && (
            <Checkbox
              checked={selection.checked}
              onCheckedChange={() => selection.onToggle(folderKey(folder.id))}
              aria-label={folder.name}
              data-testid="folder-list-check"
            />
          )}
        </TableCell>
      )}
      <TableCell className={FILE_LIST_CELL} data-row-text>
        {editing ? (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="flex min-h-8 items-center">
            <FolderNameEditor folder={folder} onRenameFolder={onRenameFolder} onDone={() => setEditing(false)} className="max-w-96 flex-1" />
          </motion.div>
        ) : (
          <div className="relative flex min-h-8 w-full min-w-0 items-center gap-2.5 text-left text-[13px] pointer-coarse:min-h-12">
            {/* A bare glyph, as on the folder tile, in the 32px column where a file row writes its format. */}
            <span className="flex w-8 shrink-0 items-center">
              <Folder className="text-muted-foreground size-4" aria-hidden />
            </span>
            {/* Below the size column, what it holds and when it changed are its second line, as a file row's (finding 15). */}
            <span className="min-w-0 shrink">
              <FolderName text={folder.name} className="text-foreground font-medium" />
              <span className={FILE_LIST_META_LINE}>{[where, count, changedAt ? formatRelativeTime(changedAt, locale) : null].filter(Boolean).join(CLAUSE_JOIN) || '\u00a0'}</span>
            </span>
            {folder.description && (
              <span className="text-muted-foreground hidden min-w-0 truncate text-xs sm:inline" title={folder.description} data-testid={`folder-description-${folder.id}`}>
                {folder.description}
              </span>
            )}
            {lockLabel && <FolderAccessMark label={lockLabel} testId={`folder-lock-${folder.id}`} />}
            {readOnly && <FolderReadOnlyBadge testId={`folder-read-only-${folder.id}`} />}
            <span className="flex-1" />
            {/* Only what departs from „all read“, as on the tile: the normal case is quiet. */}
            <FolderReadState tally={knowledge} exceptionsOnly />
            <button
              data-attr="files-open"
              type="button"
              onClick={open}
              onAuxClick={opensInNewTabOnMiddleClick({ folderId: folder.id })}
              tabIndex={roving ? -1 : undefined}
              aria-label={openLabel}
              title={title}
              className="focus-visible:ring-ring absolute inset-0 rounded-control focus-visible:ring-2"
            />
          </div>
        )}
      </TableCell>
      {where !== undefined && (
        <TableCell className={cn(FILE_LIST_PLACE_WIDTH, FILE_LIST_CELL, 'text-xs text-muted-foreground')}>
          <FolderPlace place={where} testId="folder-list-place" />
        </TableCell>
      )}
      {layout.showRank && empty('hidden @3xl/filelist:table-cell')}
      {layout.columns.index && empty(FILE_LIST_INDEX_CELL)}
      {layout.columns.approval && empty(FILE_LIST_APPROVAL_CELL)}
      {layout.columns.responsible && empty(FILE_LIST_RESPONSIBLE_CELL)}
      {layout.columns.pages && empty('hidden @5xl/filelist:table-cell')}
      {layout.columns.size && <TableCell className={cn(FILE_LIST_SIZE_CELL, FILE_LIST_CELL)}>{count}</TableCell>}
      <TableCell className={cn(FILE_LIST_DATE_CELL, FILE_LIST_CELL)}>
        {/* „—“ where nothing in it has a date: an empty cell read as a value missing (finding 21). */}
        {changedAt ? <TimeAgo date={changedAt} locale={locale} /> : counted ? '—' : null}
      </TableCell>
      {layout.actions && (
        <TableCell className="w-10 px-1 py-1 text-right pointer-coarse:w-11 pointer-coarse:px-0" /* a finger's ⋯ is 44px: in 32px it ran 8px past the table and the list scrolled sideways */ onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
          {layout.picking ? null : (actions ?? <FolderActionsMenu folder={folder} onStartRename={() => setEditing(true)} onDeleteFolder={onDeleteFolder} />)}
        </TableCell>
      )}
    </TableRow>
  )
}

'use client'

import type { ComponentType, JSX } from 'react'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Folder, FolderOpen } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SearchField } from '@/components/ui/search-field'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { FolderDestination } from '../lib/folder-path-label'
import { FolderCreateContext, insideNewFolderForm, NewFolderButton, NewFolderForm } from './folder-picker-create'

export const FOLDER_ROW =
  'hover:bg-hover focus-visible:ring-ring duration-snap flex min-h-11 w-full items-center gap-3 rounded-control px-2 py-2 text-left text-sm transition-colors ease-out focus-visible:ring-2 disabled:pointer-events-none motion-reduce:transition-none'

export interface FolderPickerListProps {
  destinations: readonly FolderDestination[]
  currentFolderId?: string | null
  canPick?: (folderId: string | null) => boolean
  pending?: boolean
  onPick: (folderId: string | null, label: string) => void
  /** The scrolling list's own bound: a dialog of its own gives it most of the screen, a step inside another dialog less. */
  listClassName?: string
  /** A choice still to be confirmed marks its current folder as chosen, not as where the item already lies. */
  current?: 'here' | 'chosen'
}

export function matching(
  destinations: readonly FolderDestination[],
  query: string
): readonly FolderDestination[] {
  const needle = query.trim().toLocaleLowerCase()
  if (needle === '') return destinations
  return destinations.filter(({ label }) => label.toLocaleLowerCase().includes(needle))
}

export function FolderPickerList({
  destinations,
  currentFolderId,
  canPick,
  pending = false,
  onPick,
  listClassName = 'max-h-[min(55dvh,26rem)]',
  current = 'here',
}: FolderPickerListProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const [query, setQuery] = useState('')
  const rows = useMemo(() => matching(destinations, query), [destinations, query])
  const allFiles = t('folders.allFiles')
  const folderCreate = useContext(FolderCreateContext)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [backFromForm, setBackFromForm] = useState(false)
  const [arriving, setArriving] = useState<string | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const parent = destinations.find(({ folder }) => folder.id === highlight) ?? null
  const parentId = parent?.folder.id ?? null
  const offersNew = folderCreate !== null && !pending && folderCreate.mayCreateIn(parentId)
  useEffect(() => {
    if (arriving === null) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-testid="folder-picker-${arriving}"]`)
    if (!row) return
    row.scrollIntoView?.({ block: 'nearest' })
    row.focus()
    setArriving(null)
  }, [arriving, rows])
  const createIn = async (name: string): Promise<boolean> => {
    const made = await folderCreate?.create(name, parentId)
    if (!made) return false
    setNaming(false)
    setQuery('')
    setHighlight(made.id)
    setArriving(made.id)
    return true
  }
  const searching = query.trim() !== ''
  const showRoot =
    !searching || allFiles.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())

  return (
    <div className="flex flex-col gap-3" data-testid="folder-picker-body">
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={t('picker.search')}
        label={t('picker.search')}
        clearLabel={t('browser.resetSearch')}
      />
      <ul
        ref={listRef}
        className={cn('-mx-2 overflow-y-auto overscroll-contain', listClassName)}
        aria-label={t('picker.list')}
        data-testid="folder-picker-list"
      >
        {showRoot && (
          <PickerRow
            label={allFiles}
            current={current}
            here={currentFolderId === null}
            highlighted={folderCreate !== null && parentId === null}
            onFocus={() => setHighlight(null)}
            disabled={pending || currentFolderId === null || canPick?.(null) === false}
            onPick={() => onPick(null, allFiles)}
            testId="folder-picker-root"
            root
          />
        )}
        {rows.map(({ folder, label }) => (
          <PickerRow
            key={folder.id}
            label={label}
            current={current}
            here={currentFolderId === folder.id}
            highlighted={folderCreate !== null && parentId === folder.id}
            onFocus={() => setHighlight(folder.id)}
            disabled={pending || currentFolderId === folder.id || canPick?.(folder.id) === false}
            onPick={() => onPick(folder.id, label)}
            testId={`folder-picker-${folder.id}`}
          />
        ))}
        {!showRoot && rows.length === 0 && (
          <li className="text-muted-foreground px-2 py-6 text-center text-sm">
            {t('picker.empty', { query: query.trim() })}
          </li>
        )}
      </ul>
      {naming && folderCreate ? (
        <NewFolderForm
          parentLabel={parent?.label ?? allFiles}
          onCreate={createIn}
          onCancel={() => {
            setNaming(false)
            setBackFromForm(true)
          }}
        />
      ) : (
        offersNew && <NewFolderButton autoFocus={backFromForm} onOpen={() => setNaming(true)} />
      )}
    </div>
  )
}

export interface FolderPickerSheetProps extends Omit<FolderPickerListProps, 'listClassName'> {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  failed?: boolean
  onCloseAutoFocus?: (event: Event) => void
}

export function FolderPickerSheet({
  open,
  onOpenChange,
  title,
  description,
  failed = false,
  onCloseAutoFocus,
  ...list
}: FolderPickerSheetProps): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-3"
        closeLabel={t('picker.close')}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (insideNewFolderForm(event.target)) event.preventDefault()
        }}
        data-testid="folder-picker"
      >
        <DialogHeader>
          <DialogTitle className="pr-10 text-base leading-snug">{title}</DialogTitle>
          <DialogDescription className="sr-only">{description ?? t('picker.description')}</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the search starts empty every time. */}
        {failed ? <p className="text-muted-foreground px-2 py-6 text-center text-sm">{t('copyRun.foldersLoadError')}</p> : <FolderPickerList {...list} />}
      </DialogContent>
    </Dialog>
  )
}

export function PickerRow({
  label,
  here,
  disabled,
  onPick,
  testId,
  root = false,
  icon,
  hint,
  current = 'here',
  highlighted = false,
  onFocus,
}: {
  label: string
  here: boolean
  highlighted?: boolean
  onFocus?: () => void
  current?: 'here' | 'chosen'
  disabled: boolean
  onPick: () => void
  testId: string
  root?: boolean
  /** A row that is not a plain folder of the tree, such as a proposed one, says so with its own glyph. */
  icon?: ComponentType<{ className?: string }>
  hint?: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const Icon = here ? Check : (icon ?? (root ? FolderOpen : Folder))
  const chosen = here && current === 'chosen'
  return (
    <li>
      <button data-attr="files-pick"
        type="button"
        disabled={disabled}
        onClick={onPick}
        onFocus={onFocus}
        data-highlighted={highlighted || undefined}
        aria-current={here ? 'true' : undefined}
        data-testid={testId}
        data-chosen={chosen || undefined}
        className={cn(
          FOLDER_ROW,
          chosen ? 'bg-selected text-foreground font-medium' : here ? 'text-muted-foreground' : 'text-foreground disabled:opacity-50',
          highlighted && !chosen && 'bg-hover'
        )}
      >
        <Icon className={cn('size-4 shrink-0', chosen ? 'text-foreground' : 'text-muted-foreground')} aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col break-words">
          <span>{label}</span>
          {hint && <span className="text-muted-foreground text-xs font-normal">{hint}</span>}
        </span>
        {here && <span className={cn('shrink-0 text-xs', chosen ? 'text-foreground' : 'text-muted-foreground')}>{t(chosen ? 'picker.chosen' : 'picker.here')}</span>}
      </button>
    </li>
  )
}

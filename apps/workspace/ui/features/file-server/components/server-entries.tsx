'use client'

import type { JSX, MouseEvent } from 'react'
import Link from 'next/link'
import { Check, Download, Ellipsis, Folder, FolderInput } from 'lucide-react'
import { serverFileHref, type ServerEntry } from '@/adapters/api/file-server-client'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { TABLE_ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TimeAgo } from '@/components/ui/time-ago'
import { documentFilesHref, FileExtChip } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { KEEP_PATHS } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatBytes, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Keeping } from '../hooks/use-keep'
import { folderHref, lastStep, wayTo } from '../lib/address'

const CELL = 'h-12 px-2 py-1'
const CHECK_CELL = 'w-10 px-1! py-1'
const SIZE_CELL = 'hidden w-28 text-right text-xs text-muted-foreground tabular-nums @xl:table-cell'
const DATE_CELL = 'hidden w-36 text-xs text-muted-foreground tabular-nums @2xl:table-cell'
const ACTIONS_CELL = 'w-12 px-1! py-1 text-right @xl:w-32'
const COVER = cn('absolute inset-0 rounded-control', FOCUS_RING)

export interface ServerEntriesProps {
  projectId: string
  /** The folder these were found below, when a search went through it. */
  foundIn: string | null
  label: string
  entries: readonly ServerEntry[]
  /** Null where the person may not file anything into the project. */
  keeping: Keeping | null
  selected: ReadonlySet<string>
  onSelect: (selected: ReadonlySet<string>) => void
  onOpenFolder: (path: string) => void
  onDownload: (path: string) => void
}

export function ServerEntries({ projectId, foundIn, label, entries, keeping, selected, onSelect, onOpenFolder, onDownload }: ServerEntriesProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const files = entries.filter(({ kind }) => kind === 'file').map(({ path }) => path)
  const selectable = files.slice(0, KEEP_PATHS)
  const all = selectable.length > 0 && selectable.every((path) => selected.has(path))
  const toggle = (path: string): void => {
    const next = new Set(selected)
    if (!next.delete(path)) next.add(path)
    onSelect(next)
  }
  return (
    <div className="@container -mx-2">
      <Table scrollX={false} aria-label={label} className="table-fixed border-separate border-spacing-0 text-left" data-testid="server-entries">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {keeping && (
              <TableHead className={CHECK_CELL}>
                {files.length > 0 && (
                  <Checkbox
                    className="mx-2"
                    checked={all ? true : selected.size > 0 ? 'indeterminate' : false}
                    onCheckedChange={() => onSelect(new Set(all ? [] : selectable))}
                    aria-label={t('place.selectAll')}
                    data-testid="server-select-all"
                  />
                )}
              </TableHead>
            )}
            <TableHead className="px-2">{t('place.name')}</TableHead>
            <TableHead className={SIZE_CELL}>{t('place.size')}</TableHead>
            <TableHead className={DATE_CELL}>{t('place.changed')}</TableHead>
            <TableHead className={ACTIONS_CELL}>
              <span className="sr-only">{t('place.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) =>
            entry.kind === 'folder' ? (
              <FolderEntry key={entry.path} projectId={projectId} entry={entry} selecting={keeping !== null} onOpen={() => onOpenFolder(entry.path)} />
            ) : (
              <FileEntry
                key={entry.path}
                projectId={projectId}
                entry={entry}
                foundIn={foundIn}
                keeping={keeping}
                checked={selected.has(entry.path)}
                full={selected.size >= KEEP_PATHS}
                onToggle={() => toggle(entry.path)}
                onDownload={() => onDownload(entry.path)}
              />
            )
          )}
        </TableBody>
      </Table>
    </div>
  )
}

const ROW = cn('group/row border-b-0 hover:bg-hover [--row-end:8px]', TABLE_ROW_HAIRLINE)
const leavesThisTab = (event: MouseEvent): boolean => event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0

function FolderEntry({ projectId, entry, selecting, onOpen }: { projectId: string; entry: ServerEntry; selecting: boolean; onOpen: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const name = lastStep(entry.path)
  const items = entry.files === undefined ? null : t('place.items', { count: entry.files, formatted: count(entry.files) })
  return (
    <TableRow className={ROW} data-testid="server-entry-folder" data-path={entry.path}>
      {selecting && <TableCell className={CHECK_CELL} />}
      <TableCell className={CELL} data-row-text>
        <div className="relative flex min-h-10 min-w-0 items-center gap-3">
          <span className="flex w-8 shrink-0 justify-center">
            <Folder className="text-muted-foreground size-4" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="text-name block truncate" title={name}>
              {name}
            </span>
            <Facts className="@xl:hidden" facts={[items]} />
          </span>
          <Link
            href={folderHref(projectId, entry.path)}
            aria-label={t('place.openFolder', { name })}
            onClick={(event) => {
              if (leavesThisTab(event)) return
              event.preventDefault()
              onOpen()
            }}
            className={COVER}
            data-attr="server-entry-folder-open"
          />
        </div>
      </TableCell>
      <TableCell className={cn(CELL, SIZE_CELL)}>{items}</TableCell>
      <TableCell className={cn(CELL, DATE_CELL)}>{entry.modified && <TimeAgo date={entry.modified} locale={locale} />}</TableCell>
      <TableCell className={ACTIONS_CELL} />
    </TableRow>
  )
}

interface FileEntryProps {
  projectId: string
  entry: ServerEntry
  foundIn: string | null
  keeping: Keeping | null
  checked: boolean
  full: boolean
  onToggle: () => void
  onDownload: () => void
}

function FileEntry({ projectId, entry, foundIn, keeping, checked, full, onToggle, onDownload }: FileEntryProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const name = lastStep(entry.path)
  const size = formatBytes(entry.size, locale)
  const kept = keeping?.results.get(entry.path)
  const running = keeping?.running.has(entry.path) ?? false
  const keep = keeping && !kept?.documentId ? () => void keeping.keep([entry.path]) : null
  const inProject = kept?.documentId ? documentFilesHref(projectId, kept.documentId) : null
  return (
    <TableRow className={cn(ROW, checked && 'bg-selected hover:bg-selected')} data-testid="server-entry-file" data-path={entry.path} data-state={checked ? 'selected' : undefined}>
      {keeping && (
        <TableCell className={CHECK_CELL}>
          <Checkbox className="mx-2" checked={checked} disabled={full && !checked} onCheckedChange={onToggle} aria-label={t('place.select', { name })} data-testid="server-select" />
        </TableCell>
      )}
      <TableCell className={CELL} data-row-text>
        <div className="relative flex min-h-10 min-w-0 items-center gap-3">
          <FileExtChip filename={name} size="sm" />
          <span className="min-w-0 flex-1">
            <MiddleTruncate text={name} className="text-name" />
            {foundIn !== null && <Facts facts={[wayTo(entry.path, foundIn)]} />}
            <Facts className="@xl:hidden" facts={[size, entry.modified ? formatRelativeTime(entry.modified, locale) : null, kept?.documentId ? t('place.inProject') : null]} />
            {kept?.status === 'failed' && !running && (
              <span role="alert" className="text-meta text-destructive block">
                {t('place.fileFailed')}
              </span>
            )}
          </span>
          <a href={serverFileHref(projectId, entry.path)} target="_blank" rel="noreferrer" aria-label={t('place.openFile', { name })} className={COVER} data-attr="server-entry-file-open" />
        </div>
      </TableCell>
      <TableCell className={cn(CELL, SIZE_CELL)}>{size}</TableCell>
      <TableCell className={cn(CELL, DATE_CELL)}>{entry.modified && <TimeAgo date={entry.modified} locale={locale} />}</TableCell>
      <TableCell className={ACTIONS_CELL}>
        <div className="hidden items-center justify-end gap-1 @xl:flex">
          {inProject ? (
            <Button asChild variant="ghost" size="sm" className="text-muted-foreground px-2 text-xs" data-attr="server-file-in-project">
              <Link href={inProject} aria-label={t('place.openInProject', { name })} data-testid="server-file-in-project">
                <Check className="text-success" aria-hidden />
                {t('place.inProject')}
              </Link>
            </Button>
          ) : (
            keep && (
              <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" loading={running} onClick={keep} aria-label={t('place.keepNamed', { name })} title={t('place.keep')} data-attr="server-file-keep" data-testid="server-file-keep">
                {!running && <FolderInput aria-hidden />}
              </Button>
            )
          )}
          <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={onDownload} aria-label={t('place.downloadNamed', { name })} title={t('place.download')} data-attr="server-file-download" data-testid="server-file-download">
            <Download aria-hidden />
          </Button>
        </div>
        <div className="@xl:hidden">
          <ActionMenu
            mode="dropdown"
            subject={name}
            entries={[
              ...(keep ? [{ type: 'item' as const, id: 'keep', label: t('place.keep'), icon: FolderInput, onSelect: keep, attr: 'server-file-keep' }] : []),
              ...(inProject ? [{ type: 'item' as const, id: 'in-project', label: t('place.openInProject', { name }), icon: Check, href: inProject, attr: 'server-file-in-project' }] : []),
              { type: 'item', id: 'download', label: t('place.download'), icon: Download, onSelect: onDownload, attr: 'server-file-download' },
            ]}
            trigger={
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" loading={running} aria-label={t('place.folderMenu', { name })} data-attr="server-file-menu" data-testid="server-file-menu">
                {!running && <Ellipsis aria-hidden />}
              </Button>
            }
          />
        </div>
      </TableCell>
    </TableRow>
  )
}

function Facts({ facts, className }: { facts: readonly (string | null | undefined)[]; className?: string }): JSX.Element | null {
  const said = facts.filter(Boolean).join(CLAUSE_JOIN)
  return said ? <span className={cn('text-meta text-muted-foreground block truncate tabular-nums', className)}>{said}</span> : null
}

'use client'

import type { JSX, KeyboardEvent, MouseEvent } from 'react'
import Link from 'next/link'
import { Check, CircleCheck, Download, Ellipsis, Folder, FolderInput, FolderTree } from 'lucide-react'
import { serverFileHref, type ServerEntry } from '@/adapters/api/file-server-client'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { ROW_REVEAL, TABLE_ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { documentFilesHref, FileExtChip, usePhoneLayout } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { KEEP_RUN_MAX } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, OFFICE_TIME_ZONE, formatAbsoluteTime, formatBytes } from '@/lib/format'
import { savedWhen } from '../lib/saved-when'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import { serverHref } from '@/shared/navigation/server-href'
import { useAhead } from '../hooks/use-ahead'
import { lastStep, wayTo } from '../lib/address'
import { standingOf, type Keeping, type Standing } from '../lib/keeping'
import { opensHere, readsHere } from '../lib/shown'

const CELL = 'h-12 px-2 py-1'
const CHECK_CELL = 'w-10 px-1! py-1'
const SIZE_CELL = 'hidden w-28 px-2! text-right text-xs text-muted-foreground tabular-nums @xl:table-cell'
const DATE_CELL = 'hidden w-36 px-2! text-xs text-muted-foreground tabular-nums @2xl:table-cell'
const STANDING_CELL = 'hidden w-44 px-1! py-1 @xl:table-cell'
const ACTIONS_CELL = 'w-12 px-1! py-1 text-right'
const COVER = cn('absolute inset-0 rounded-control', FOCUS_RING)

export interface ServerEntriesProps {
  projectId: string
  foundIn: string | null
  label: string
  entries: readonly ServerEntry[]
  keeping: Keeping | null
  /** Null where files are only looked at and filed one by one. */
  selection: { paths: ReadonlySet<string>; change: (paths: ReadonlySet<string>) => void } | null
  onOpenFolder?: (path: string) => void
  onRestOnFolder?: (path: string) => void
  onOpenFile: (path: string) => void
  onDownload: (path: string) => void
}

export function ServerEntries({ projectId, foundIn, label, entries, keeping, selection: offered, onOpenFolder, onRestOnFolder, onOpenFile, onDownload }: ServerEntriesProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const files = entries.filter(({ kind }) => kind === 'file').map(({ path }) => path)
  const phone = usePhoneLayout()
  const selecting = offered !== null && offered.paths.size > 0
  const selection = files.length > 0 && (!phone || selecting) ? offered : null
  const showsCopies = entries.some((entry) => standingOf(entry, keeping).inProject !== null)
  const selectable = files.slice(0, KEEP_RUN_MAX)
  const all = selection !== null && selectable.length > 0 && selectable.every((path) => selection.paths.has(path))
  const toggle = (path: string): void => {
    const next = new Set(offered?.paths)
    if (!next.delete(path)) next.add(path)
    offered?.change(next)
  }
  return (
    <div className="@container -mx-2">
      <Table scrollX={false} aria-label={label} className="table-fixed border-separate border-spacing-0 text-left" data-testid="server-entries">
        <TableHeader className={cn(!selection && ['hidden', foundIn === null && '@xl:table-header-group'])}>
          <TableRow className="hover:bg-transparent">
            {selection && (
              <TableHead className={CHECK_CELL}>
                <Checkbox
                  className="mx-2 block"
                  checked={all ? true : selection.paths.size > 0 ? 'indeterminate' : false}
                  onCheckedChange={() => selection.change(new Set(all ? [] : selectable))}
                  aria-label={t('place.selectAll')}
                  data-testid="server-select-all"
                />
              </TableHead>
            )}
            <TableHead className="px-2">{t('place.name')}</TableHead>
            <TableHead className={SIZE_CELL}>{t('place.size')}</TableHead>
            <TableHead className={DATE_CELL}>{t('place.changed')}</TableHead>
            {showsCopies && (
              <TableHead className={STANDING_CELL}>
                <span className="sr-only">{t('place.own')}</span>
              </TableHead>
            )}
            <TableHead className={ACTIONS_CELL}>
              <span className="sr-only">{t('place.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) =>
            entry.kind === 'folder' ? (
              <FolderEntry key={entry.path} projectId={projectId} entry={entry} wraps={phone} showsCopies={showsCopies} selecting={selection !== null} copying={keeping?.running.has(entry.path) ?? false} onCopy={keeping && (() => void keeping.keepFolder(entry.path))} onOpen={() => onOpenFolder?.(entry.path)} onRest={() => onRestOnFolder?.(entry.path)} />
            ) : (
              <FileEntry
                key={entry.path}
                projectId={projectId}
                entry={entry}
                foundIn={foundIn}
                standing={standingOf(entry, keeping)}
                choice={selection && { some: selection.paths.size > 0, checked: selection.paths.has(entry.path), full: selection.paths.size >= KEEP_RUN_MAX, toggle: () => toggle(entry.path) }}
                onSelect={phone && offered && !selecting ? () => toggle(entry.path) : null}
                wraps={phone}
                showsCopies={showsCopies}
                onOpen={() => onOpenFile(entry.path)}
                onDownload={() => onDownload(entry.path)}
              />
            )
          )}
        </TableBody>
      </Table>
    </div>
  )
}

const ROW = cn('group/row border-b-0 hover:bg-hover [--row-end:8px] [--row-lead:3.25rem]', TABLE_ROW_HAIRLINE)

/** Opens here on a plain click and on the space bar; with a modifier the link opens a tab of its own. */
const opens = (open: () => void) => ({
  onClick: (event: MouseEvent) => {
    if (!isPlainClick(event)) return
    event.preventDefault()
    open()
  },
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== ' ') return
    event.preventDefault()
    open()
  },
})

interface FolderEntryProps {
  projectId: string
  entry: ServerEntry
  wraps: boolean
  showsCopies: boolean
  selecting: boolean
  copying: boolean
  /** Null where the person may not file anything into the project. */
  onCopy: (() => void) | null
  onOpen: () => void
  onRest: () => void
}

function FolderEntry({ projectId, entry, wraps, showsCopies, selecting, copying, onCopy, onOpen, onRest }: FolderEntryProps): JSX.Element {
  const ahead = useAhead(onRest)
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const name = lastStep(entry.path)
  const items = entry.files === undefined ? null : t('place.items', { count: entry.files, formatted: count(entry.files) })
  return (
    <TableRow className={ROW} data-testid="server-entry-folder" data-path={entry.path} onPointerEnter={ahead.onPointerEnter} onPointerLeave={ahead.onPointerLeave}>
      {selecting && <TableCell className={CHECK_CELL} data-row-skip />}
      <TableCell className={CELL} data-row-text>
        <div className="relative flex min-h-10 min-w-0 items-center gap-3">
          <span className="flex w-8 shrink-0 justify-center">
            <Folder className="text-muted-foreground size-4" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className={cn('text-name block', wraps ? 'line-clamp-3 [overflow-wrap:anywhere]' : 'truncate')} title={name}>
              {name}
            </span>
            <Facts className="@xl:hidden" facts={[items]} />
          </span>
          <Link
            href={serverHref(projectId, entry.path)}
            aria-label={t('place.openFolder', { name })}
            {...opens(onOpen)}
            onFocus={ahead.onFocus}
            onBlur={ahead.onBlur}
            className={COVER}
            data-attr="server-entry-folder-open"
          />
        </div>
      </TableCell>
      <TableCell className={cn(CELL, SIZE_CELL)}>{items}</TableCell>
      <TableCell className={cn(CELL, DATE_CELL)}>{entry.modified && <SavedWhen modified={entry.modified} locale={locale} />}</TableCell>
      {showsCopies && <TableCell className={STANDING_CELL} />}
      <TableCell className={ACTIONS_CELL}>
        {onCopy && (
          <ActionMenu
            mode="dropdown"
            subject={name}
            entries={[{ type: 'item', id: 'keep', label: t('place.keepFolder'), icon: FolderInput, onSelect: onCopy, attr: 'server-folder-keep' }]}
            trigger={
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" loading={copying} aria-label={t('place.folderMenu', { name })} data-attr="server-entry-folder-menu" data-testid="server-entry-folder-menu">
                {!copying && <Ellipsis aria-hidden />}
              </Button>
            }
          />
        )}
      </TableCell>
    </TableRow>
  )
}

interface FileEntryProps {
  projectId: string
  entry: ServerEntry
  foundIn: string | null
  standing: Standing
  choice: { some: boolean; checked: boolean; full: boolean; toggle: () => void } | null
  onSelect: (() => void) | null
  wraps: boolean
  showsCopies: boolean
  onOpen: () => void
  onDownload: () => void
}

function FileEntry({ projectId, entry, foundIn, standing, choice, onSelect, wraps, showsCopies, onOpen, onDownload }: FileEntryProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const name = lastStep(entry.path)
  const size = formatBytes(entry.size, locale)
  const way = foundIn === null ? null : wayTo(entry.path, foundIn)
  const here = opensHere(entry.path) || readsHere(entry.path)
  const { inProject, running, problem, keep, keepElsewhere } = standing
  const documentHref = inProject && documentFilesHref(projectId, inProject.document_id)
  const state = inProject && t(inProject.newer ? 'place.older' : 'place.inProject')
  const checked = choice?.checked ?? false
  return (
    <TableRow className={cn(ROW, checked && 'bg-selected hover:bg-selected')} data-testid="server-entry-file" data-path={entry.path} data-state={checked ? 'selected' : undefined}>
      {choice && (
        <TableCell className={CHECK_CELL} data-row-skip>
          <Checkbox className={cn('mx-2 block', !choice.some && ROW_REVEAL)} checked={checked} disabled={choice.full && !checked} onCheckedChange={choice.toggle} aria-label={t('place.select', { name })} data-testid="server-select" />
        </TableCell>
      )}
      <TableCell className={CELL} data-row-text>
        <div className="relative flex min-h-10 min-w-0 items-center gap-3">
          <FileExtChip filename={name} size="sm" />
          <span className="min-w-0 flex-1">
            {wraps ? <span className="text-name line-clamp-3 [overflow-wrap:anywhere]">{name}</span> : <MiddleTruncate text={name} className="text-name" />}
            <Facts className="hidden @xl:block" facts={[way]} />
            <Facts className="@xl:hidden" facts={[state, way, !wraps && size, entry.modified ? savedWhen(entry.modified, locale) : null]} />
            {problem && (
              <span role="alert" className="text-meta text-destructive block">
                {t(`place.problems.${problem}`)}
              </span>
            )}
          </span>
          <a
            href={here ? serverHref(projectId, entry.path) : serverFileHref(projectId, entry.path)}
            aria-label={t(here ? 'place.openFile' : 'place.downloadNamed', { name })}
            {...opens(here ? onOpen : onDownload)}
            className={COVER}
            data-attr="server-entry-file-open"
          />
        </div>
      </TableCell>
      <TableCell className={cn(CELL, SIZE_CELL)}>{size}</TableCell>
      <TableCell className={cn(CELL, DATE_CELL)}>{entry.modified && <SavedWhen modified={entry.modified} locale={locale} />}</TableCell>
      {showsCopies && <TableCell className={STANDING_CELL}>
        {keep && inProject ? (
          <Button type="button" variant="secondary" size="sm" className="px-2" loading={running} onClick={keep} aria-label={t('place.keepNewer', { name })} title={t('place.keepNewer', { name })} data-attr="server-file-keep-newer" data-testid="server-file-keep-newer">
            {t('place.newer')}
          </Button>
        ) : (
          documentHref && (
            <Button asChild variant="ghost" size="sm" className="text-muted-foreground max-w-full min-w-0 gap-1.5 px-2 text-xs font-normal" data-attr="server-file-in-project">
              <Link href={documentHref} aria-label={t('place.openInProject', { name })} data-testid="server-file-in-project">
                {!inProject.newer && !inProject.differs && <Check className="text-success" aria-hidden />}
                <span className="truncate">{state}</span>
              </Link>
            </Button>
          )
        )}
      </TableCell>}
      <TableCell className={ACTIONS_CELL}>
        <ActionMenu
          mode="dropdown"
          subject={name}
          entries={[
            ...(keep ? [{ type: 'item' as const, id: 'keep', label: t(inProject ? 'place.newer' : 'place.keep'), icon: FolderInput, onSelect: keep, attr: 'server-file-keep' }] : []),
            ...(keepElsewhere ? [{ type: 'item' as const, id: 'keep-elsewhere', label: t('place.keepElsewhere'), icon: FolderTree, onSelect: keepElsewhere, attr: 'server-file-keep-elsewhere' }] : []),
            ...(documentHref ? [{ type: 'item' as const, id: 'in-project', label: t('place.openCopy'), icon: Check, href: documentHref, attr: 'server-file-in-project' }] : []),
            ...(onSelect ? [{ type: 'item' as const, id: 'select', label: t('place.selectOne'), icon: CircleCheck, onSelect, attr: 'server-file-select' }] : []),
            { type: 'item', id: 'download', label: t('place.download'), icon: Download, onSelect: onDownload, attr: 'server-file-download' },
          ]}
          trigger={
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" loading={running} aria-label={t('place.folderMenu', { name })} data-attr="server-file-menu" data-testid="server-file-menu">
              {!running && <Ellipsis aria-hidden />}
            </Button>
          }
        />
      </TableCell>
    </TableRow>
  )
}

function Facts({ facts, className }: { facts: readonly (string | false | null | undefined)[]; className?: string }): JSX.Element | null {
  const said = facts.filter(Boolean).join(CLAUSE_JOIN)
  return said ? <span className={cn('text-meta text-muted-foreground block truncate tabular-nums', className)}>{said}</span> : null
}

function SavedWhen({ modified, locale }: { modified: string; locale: string }): JSX.Element {
  return (
    <time dateTime={modified} title={formatAbsoluteTime(modified, locale, OFFICE_TIME_ZONE)} suppressHydrationWarning>
      {savedWhen(modified, locale)}
    </time>
  )
}

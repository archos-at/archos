'use client'

import { fileExtensionLabel } from '../document-kind'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { AlertTriangle, Folder, MoreHorizontal, NotebookText, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  FolderBinRequestError,
  listFolderBin,
  purgeFolderNow,
  restoreDocument,
  restoreFolder,
  type FolderBinEntry,
  type FolderBinListing,
} from '@/adapters/api/folder-bin-client'
import { ActionMenu } from '@/components/ui/action-menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { ROW_GLYPH_PRESS, ROW_HAIRLINE, ROW_REVEAL } from '@/components/ui/row-hairline'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { PresentRows } from '@/components/motion/presence-list'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { CLAUSE_JOIN, formatDate } from '@/lib/format'
import type { DocumentShelf } from '@/lib/documents/shelf'
import { FOLDER_LIST_DELETED_REASON, FOLDER_NAME_TAKEN_REASON, RESTORE_FOLDER_FIRST_REASON } from '@/lib/projects/folder-bin-codes'
import { binPathOf } from '@/lib/projects/folder-bin-wire'
import { cn } from '@/lib/utils'
import { useBinEntryRuns } from '../hooks/use-bin-entry-runs'
import { LEVEL_WAIT_MS } from '../hooks/use-until-loaded'
import { documentsRestored } from '../lib/restored-documents'
import { FolderBinToolbar, binShelfCopyKey, restorableIds } from './folder-bin-toolbar'

export interface FolderBinPanelProps {
  shelf: DocumentShelf
}

export function FolderBinPanel({ shelf }: FolderBinPanelProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const binPath = binPathOf(shelf)
  const [listing, setListing] = useState<FolderBinListing | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [purging, setPurging] = useState<FolderBinEntry | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())

  const date = (iso: string): string => formatDate(iso, locale)

  const [loadingMore, setLoadingMore] = useState(false)

  const reload = useCallback(async () => {
    try {
      setListing(await listFolderBin(binPath))
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [binPath])
  useEffect(() => {
    void reload()
  }, [reload])
  const slow = useDelayedFlag(!listing && !loadFailed, LEVEL_WAIT_MS)
  const runs = useBinEntryRuns(shelf, reload)
  const pick = (folderId: string, on: boolean): void =>
    setPicked((now) => {
      const next = new Set(now)
      if (on) next.add(folderId)
      else next.delete(folderId)
      return next
    })

  const loadMore = async (): Promise<void> => {
    if (!listing?.nextCursor) return
    setLoadingMore(true)
    try {
      const next = await listFolderBin(binPath, listing.nextCursor)
      setListing((now) => {
        if (!now) return next
        const shown = new Set(now.entries.map((entry) => entry.folderId))
        return {
          ...now,
          entries: [...now.entries, ...next.entries.filter((entry) => !shown.has(entry.folderId))],
          nextCursor: next.nextCursor,
        }
      })
    } catch {
      toast.error(t('bin.loadError'))
    } finally {
      setLoadingMore(false)
    }
  }

  const whyNotRestored = (error: unknown, { name, document }: FolderBinEntry): string => {
    const { reason = null, folderName = null } = error instanceof FolderBinRequestError ? error : {}
    if (reason === FOLDER_NAME_TAKEN_REASON) return t('bin.restoreNameTaken', { name })
    if (reason === 'folder-read-only') return t('bin.restoreReadOnly')
    if (reason === RESTORE_FOLDER_FIRST_REASON) return t('bin.restoreFolderFirst', { name, folder: folderName ?? '' })
    if (reason === FOLDER_LIST_DELETED_REASON) return t('bin.restoreListDeleted', { name, folder: folderName ?? '' })
    return t(document ? 'bin.forDocument.restoreError' : 'bin.restoreError')
  }

  const restore = async (entry: FolderBinEntry): Promise<void> => {
    setBusyId(entry.folderId)
    try {
      const restored = entry.document
        ? await restoreDocument(entry.document.id)
        : await restoreFolder(binPath, entry.folderId)
      toast.success(
        restored.restoredTo === 'root'
          ? t(binShelfCopyKey(shelf, 'restoredToRoot'), { name: entry.name })
          : t('bin.restored', { name: entry.name })
      )
      documentsRestored()
      await reload()
    } catch (error) {
      toast.error(whyNotRestored(error, entry))
    } finally {
      setBusyId(null)
    }
  }

  const purge = async (): Promise<void> => {
    if (!purging) return
    const entry = purging
    try {
      await purgeFolderNow(binPath, entry.folderId)
      toast.success(t('bin.purged', { name: entry.name }))
      await reload()
    } catch (error) {
      const held = error instanceof FolderBinRequestError && error.reason === 'legal_hold'
      const reason = held ? 'held' : 'purgeError'
      toast.error(t(entry.document ? `bin.forDocument.${reason}` : `bin.${reason}`))
      throw error
    }
  }


  if (!listing && !loadFailed) {
    return (
      <div key="loading" className={BIN_FRAME} data-testid="folder-bin-loading">
        {slow && <Spinner size="sm" className="arrives m-auto" />}
      </div>
    )
  }

  if (loadFailed || !listing) {
    return (
      <div className={BIN_FRAME}>
        <EmptyState
          variant="bare"
          icon={AlertTriangle}
          tone="destructive"
          title={t('bin.loadError')}
          action={
            <Button variant="secondary" size="sm" onClick={() => void reload()}>
              <RefreshCw className="size-3.5" aria-hidden />
              {t('bin.retry')}
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div key="loaded" className={cn(BIN_FRAME, 'arrives')} data-testid="folder-bin">
      {listing.entries.length > 0 && (
        <FolderBinToolbar
          listing={listing}
          picked={new Set(restorableIds(listing.entries).filter((id) => picked.has(id)))}
          onPick={(ids) => setPicked(new Set(ids))}
          runs={runs}
        />
      )}
      {listing.entries.length === 0 ? (
        <div className="arrives my-auto">
          <EmptyState variant="bare" icon={Trash2} title={t('bin.empty')} description={t('bin.emptyHint')} />
        </div>
      ) : (
        <ul className="-mx-4 flex max-w-[calc(880px+2rem)] flex-col">
          <PresentRows>
          {listing.entries.map((entry) => {
            const meta = binMetaLine(entry, t, date)
            return (
              <Item key={entry.folderId} as="li" className={`group/row items-center gap-3 rounded-surface py-2.5 hover:bg-hover [--row-end:16px] [--row-text:60px] ${ROW_HAIRLINE}`} /* the line from the name (16px inset, 32px column, 12px gap) */ data-testid={`bin-entry-${entry.folderId}`}>
                {/* The list's 32px column: a document's format in words, as the file list writes it, a folder's glyph. */}
                {entry.canRestore && (
                  <Checkbox
                    className="self-start mt-0.5"
                    checked={picked.has(entry.folderId)}
                    onCheckedChange={(on) => pick(entry.folderId, on === true)}
                    aria-label={t('bin.selectEntry', { name: entry.name })}
                    data-testid={`bin-select-${entry.folderId}`}
                    data-attr="bin-entry-select"
                  />
                )}
                <ItemMedia className="h-5 w-8 justify-start self-start" /* on the edge and on the name's line */>
                  {entry.document?.isPage ? (
                    <NotebookText className="text-muted-foreground size-4" aria-hidden data-testid={`bin-page-${entry.folderId}`} />
                  ) : entry.document ? (
                    <span className="text-muted-foreground text-[11px] font-medium uppercase" aria-hidden>
                      {fileExtensionLabel(entry.document.name) || '—'}
                    </span>
                  ) : (
                    <Folder className="text-muted-foreground size-4" aria-hidden />
                  )}
                </ItemMedia>
                <ItemContent>
                  <ItemTitle title={entry.path} className="text-name">{entry.name}</ItemTitle>
                  {/* What it holds, who deleted it and when it goes, on one line: three lines of meta per row was a form.
                      What stays is the line's point, in ink at 500. On a phone the line is two fixed ones (below). */}
                  <ItemDescription className="text-meta truncate first-letter:uppercase max-sm:hidden" title={meta.text} data-testid={`bin-meta-${entry.folderId}`}>
                    {meta.lead}
                    {CLAUSE_JOIN}
                    {/* Before its clause („◌ wird gerade …“). */}
                    {entry.status === 'purging' && <Spinner size="xs" className="mr-1 inline-block align-[-2px]" />}
                    <span className="text-foreground font-medium">{meta.fate}</span>
                  </ItemDescription>
                  {/* A phone's row is 72px: what it holds, then what stays and who deleted it (or why it cannot come
                      back), each one line that breaks only between clauses. Round 3 wrapped one long line into three
                      with a „·“ left at a line's end. */}
                  {meta.phone.map((line, index) => (
                    <ItemDescription key={index} className="text-meta truncate first-letter:uppercase sm:hidden" title={meta.text} data-testid={`bin-meta-phone-${entry.folderId}`}>
                      {index === 1 && entry.status === 'purging' && <Spinner size="xs" className="mr-1 inline-block align-[-2px]" />}
                      {index === 1 ? <span className="text-foreground font-medium">{line[0]}</span> : line[0]}
                      {line.slice(1).map((clause) => `${CLAUSE_JOIN}${clause}`).join('')}
                    </ItemDescription>
                  ))}
                </ItemContent>
                <ItemActions className="gap-1">
                  {/* One visible action per row; the one that destroys sits behind the ⋯ (hover, focus, a coarse pointer),
                      left of the press so the press keeps the column's edge. */}
                  {listing.canPurge && entry.status !== 'purging' && (
                    <ActionMenu
                      mode="dropdown"
                      align="end"
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon"
                          className={`text-muted-foreground size-8 pointer-coarse:size-11 ${ROW_REVEAL}`}
                          aria-label={t('bin.purge')}
                          data-testid={`bin-actions-${entry.folderId}`}
                          data-attr="bin-folder-menu"
                        >
                          <MoreHorizontal className="size-4" aria-hidden />
                        </Button>
                      }
                      entries={[
                        {
                          type: 'item',
                          id: 'purge',
                          label: t('bin.purge'),
                          icon: Trash2,
                          variant: 'destructive',
                          testId: `bin-purge-${entry.folderId}`,
                          attr: 'bin-folder-purge',
                          onSelect: () => setPurging(entry),
                        },
                      ]}
                    />
                  )}
                  {/* Where the press would be, the reason it is not, in one muted line: a hole in the press column was a question. */}
                  {!entry.canRestore && entry.restoreBlocked && (
                    <span className="text-muted-foreground text-meta max-sm:hidden whitespace-nowrap" data-testid={`bin-blocked-${entry.folderId}`}>
                      {t(`bin.restoreBlockedShort.${entry.restoreBlocked}`)}
                    </span>
                  )}
                  {/* Every row offers the same action, so at rest it is a ghost glyph and the labelled press comes
                      under the pointer and on focus (principle 6): five „Wiederherstellen“ in a column was round 3. A
                      coarse pointer keeps the 44px glyph. */}
                  {entry.canRestore && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className={ROW_GLYPH_PRESS}
                      aria-label={t('bin.restore')}
                      disabled={busyId === entry.folderId}
                      onClick={() => void restore(entry)}
                      data-testid={`bin-restore-${entry.folderId}`}
                      data-attr="bin-folder-restore"
                    >
                      <RotateCcw className="size-3.5" aria-hidden />
                      <span className="sr-only pointer-fine:group-hover/row:not-sr-only pointer-fine:group-focus-within/row:not-sr-only">{t('bin.restore')}</span>
                    </Button>
                  )}
                </ItemActions>
              </Item>
            )
          })}
          </PresentRows>
        </ul>
      )}
      {listing.nextCursor && (
        <Button variant="secondary" size="sm" className="self-center" disabled={loadingMore} onClick={() => void loadMore()}>
          {t('bin.loadMore')}
        </Button>
      )}

      <ConfirmDialog
        open={purging !== null}
        onOpenChange={(open) => (open ? undefined : setPurging(null))}
        title={t('bin.purgeTitle', { name: purging?.name ?? '' })}
        description={purging ? purgeDescription(purging, shelf, t) : ''}
        confirmLabel={t('bin.purge')}
        cancelLabel={t('bin.cancel')}
        onConfirm={purge}
        confirmTestId="bin-purge-confirm"
      />
    </div>
  )
}

function purgeDescription(entry: FolderBinEntry, shelf: DocumentShelf, t: Translator): string {
  if (!entry.document) return t(binShelfCopyKey(shelf, 'purgeDescription'), { documents: entry.documents })
  const gone =
    entry.subpages > 0
      ? t('bin.forDocument.purgeWithSubpages', { count: entry.subpages })
      : t('bin.forDocument.purgeDescription')
  return shelf.kind === 'project' ? `${gone} ${t('bin.forDocument.purgeDerived')}` : gone
}

function binMetaLine(
  entry: FolderBinEntry,
  t: Translator,
  date: (iso: string) => string,
): { text: string; lead: string; fate: string; phone: string[][] } {
  const contents = entry.document
    ? entry.subpages > 0 && t('bin.contentsSubpages', { count: entry.subpages })
    : [
        entry.documents > 0 && t('bin.contentsDocuments', { count: entry.documents }),
        entry.folders > 0 && t('bin.contentsFolders', { count: entry.folders }),
      ]
        .filter(Boolean)
        .join(CLAUSE_JOIN) || t('bin.contentsDocuments', { count: 0 })
  const deleted = entry.deletedBy.name
    ? t('bin.deletedBy', { name: entry.deletedBy.name, date: date(entry.deletedAt) })
    : t('bin.deletedOn', { date: date(entry.deletedAt) })
  const fate =
    entry.status === 'purging' ? t('bin.purging') : entry.status === 'failed' ? t('bin.failed') : t('bin.purgeOn', { date: date(entry.purgeAfter) })
  const lead = [contents, deleted].filter(Boolean).join(CLAUSE_JOIN)
  const blocked = !entry.canRestore && entry.restoreBlocked ? t(`bin.restoreBlockedShort.${entry.restoreBlocked}`) : null
  const phone = [
    [contents || t('bin.deletedOn', { date: date(entry.deletedAt) })],
    [fate, blocked ?? entry.deletedBy.name].filter((clause): clause is string => Boolean(clause)),
  ]
  return { text: `${lead}${CLAUSE_JOIN}${fate}`, lead, fate, phone }
}

const BIN_FRAME = 'flex min-h-48 flex-col gap-6'

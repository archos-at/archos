'use client'

import { useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { documentFilesHref } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, ServerCopied, ServerCopies } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatMomentNamingToday } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useDeleteCopies } from '../hooks/use-delete-copies'
import type { Loaded } from '../hooks/use-loaded'
import { SERVER_FILES_LOG } from '../lib/address'
import { howManyToDelete } from '../lib/copies-to-delete'
import { readingStage } from '../lib/reading'
import { AskIt } from './ask-it'
import { DeleteCopiesDialog } from './delete-copies-dialog'
import { KeptList } from './what-is-kept'

const ROW = cn('flex min-h-11 w-full items-center gap-3 text-left text-sm', FOCUS_RING)

const RowEnd = ({ children }: { children?: ReactNode }): JSX.Element => (
  <span className="text-muted-foreground ml-auto flex shrink-0 items-center gap-1.5 tabular-nums">
    {children}
    <ChevronRight className="size-4" aria-hidden />
  </span>
)

/** What an office asks about a server that works: each question is one row, and its answer opens. */
export function ServerDetails({ server, copied }: { server: FileServerView; copied: Loaded<ServerCopies> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const { data, problem, reload } = copied
  const { deleting, deleteAll } = useDeleteCopies(reload)
  const [open, setOpen] = useState<'copies' | 'delete' | 'kept' | null>(null)
  const close = (next: boolean): void => setOpen(next ? open : null)
  const copies = data?.copies ?? []
  const toDelete = data?.toDelete
  const mayDelete = !deleting && howManyToDelete(toDelete) > 0
  const failed = !data && problem !== null
  return (
    <>
      <ul className="border-hairline mt-3 border-t px-6" data-testid="file-server-details">
        <li className={ROW_HAIRLINE}>
          {data && copies.length === 0 ? (
            <p className={ROW}>
              {t('copies.title')}
              <span className="text-muted-foreground ml-auto">{t('copies.none')}</span>
            </p>
          ) : (
            <button type="button" className={ROW} onClick={() => (failed ? void reload() : setOpen('copies'))} disabled={!data && !failed} data-attr="file-server-copies" data-testid="file-server-copies-show">
              {t('copies.title')}
              <RowEnd>{failed ? t('copies.again') : data && `${count(copies.length)}${data.complete ? '' : '+'}`}</RowEnd>
            </button>
          )}
        </li>
        <li className={ROW_HAIRLINE}>
          <Link href={SERVER_FILES_LOG} className={ROW} data-attr="file-server-log" data-testid="file-server-log">
            {t('copies.log')}
            <RowEnd />
          </Link>
        </li>
        <li className={ROW_HAIRLINE}>
          <button type="button" className={ROW} onClick={() => setOpen('kept')} data-attr="file-server-kept" data-testid="file-server-kept">
            {t('kept.title')}
            <RowEnd />
          </button>
        </li>
      </ul>
      <Dialog open={open === 'copies'} onOpenChange={close}>
        <DialogContent className="grid-rows-[auto_minmax(0,1fr)_auto] sm:max-h-[min(36rem,calc(100dvh-4rem))]" data-testid="file-server-copies">
          <DialogHeader>
            <DialogTitle>{t('copies.title')}</DialogTitle>
            <DialogDescription>{t(mayDelete ? 'copies.inSightOnly' : 'copies.inSight')}</DialogDescription>
          </DialogHeader>
          <ul className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1">
            {copies.map((copy) => (
              <CopyRow key={copy.documentId} copy={copy} />
            ))}
          </ul>
          {mayDelete && (
            <DialogFooter>
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setOpen('delete')} data-attr="file-server-copies-delete" data-testid="file-server-copies-delete">
                {t('copies.delete.open')}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      {toDelete && (
        <DeleteCopiesDialog
          copies={toDelete}
          open={open === 'delete'}
          onClose={() => setOpen(null)}
          onConfirm={() => void deleteAll(toDelete)}
        />
      )}
      <Dialog open={open === 'kept'} onOpenChange={close}>
        <DialogContent data-testid="file-server-about">
          <DialogHeader>
            <DialogTitle>{t('kept.title')}</DialogTitle>
            <DialogDescription>{t('kept.onServer')}</DialogDescription>
          </DialogHeader>
          <KeptList className="text-sm" />
          <About server={server} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function CopyRow({ copy: { documentId, name, projectId, projectName, copiedBy, copiedAt } }: { copy: ServerCopied }): JSX.Element {
  const { locale } = useLocale()
  return (
    <li className={cn(ROW_HAIRLINE, 'min-w-0 py-2.5')} data-testid="file-server-copy">
      <Link href={documentFilesHref(projectId, documentId)} className="text-name [overflow-wrap:anywhere] underline-offset-[3px] hover:underline" data-attr="file-server-copy-open">
        {name}
      </Link>
      <p className="text-meta text-muted-foreground truncate">{[projectName, copiedBy, formatMomentNamingToday(copiedAt, locale)].filter(Boolean).join(CLAUSE_JOIN)}</p>
    </li>
  )
}

function About({ server }: { server: FileServerView }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const { folders, version, reading, connected } = server
  const when = formatMomentNamingToday(server.connectedAt, locale)
  return (
    <div className="border-hairline text-meta text-muted-foreground flex flex-col gap-1 border-t pt-4 text-pretty">
      <p>
        {[t('server.connectedAt', { when }), t('server.version', { version })].join(CLAUSE_JOIN)}
      </p>
      {folders.length > 0 && (
        <p>
          {t('server.shares', { folders: folders.map(({ name }) => name).join(', ') })} {connected && <AskIt server={server} about="folders" />}
        </p>
      )}
      {reading && readingStage(reading) === 'done' && reading.withoutText > 0 && <p data-testid="file-server-scans">{t('server.readingScans', { count: reading.withoutText, formatted: count(reading.withoutText) })}</p>}
    </div>
  )
}

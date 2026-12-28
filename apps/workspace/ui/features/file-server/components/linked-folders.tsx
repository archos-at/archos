'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { ChevronRight, Ellipsis, Folder, Plus, Server, TriangleAlert, Unlink, X } from 'lucide-react'
import { listLinkedFolders } from '@/adapters/api/file-server-client'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionLabel } from '@/components/ui/section-label'
import { SuggestionPanel } from '@/components/ui/suggestion-panel'
import { WhileOpen } from '@/components/ui/while-open'
import { FileGrid, FOLDER_GRID, FolderName, readStored, writeStored } from '@/features/documents'
import { useMounted } from '@/hooks/use-mounted'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { formatMoment } from '@/lib/format'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { folderHref } from '../lib/address'
import { isAway, type ServerPlace } from '../lib/place'
import { LinkFolderDialog } from './link-folder-dialog'
import { UnlinkDialog } from './unlink-dialog'

const READ_EVERY_MS = 60_000

export interface LinkedFoldersProps {
  projectId: string
  projectName: string
  place: ServerPlace
  /** The page of their own says that nothing is linked; among the project's files only who may link hears of it. */
  alone?: boolean
}

/** The folders of the office's server that belong to this project, where its own files are. */
export function LinkedFolders({ projectId, projectName, place, alone = false }: LinkedFoldersProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { data, reload, replace } = useLoaded(`linked:${projectId}`, async (signal) => (await listLinkedFolders(projectId, signal)).folders as readonly LinkedFolder[], {
    initial: place.folders,
    everyMs: READ_EVERY_MS,
  })
  useOfficeEvents(reload)
  const [linking, setLinking] = useState(false)
  const [leaving, setLeaving] = useState<LinkedFolder | null>(null)
  const folders = data ?? place.folders
  const mayLink = place.mayLink && place.serverName !== null
  const link = (): void => setLinking(true)

  const shown = (): JSX.Element | null => {
    if (folders.length > 0) {
      return (
        <section aria-label={t('place.heading')} data-testid="server-folders">
          <div className="mb-1 flex min-h-8 items-center gap-2">
            <SectionLabel as="h2" className="px-0">
              {t('place.heading')}
            </SectionLabel>
            {mayLink && (
              <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={link} aria-label={t('place.linkMore')} title={t('place.linkMore')} data-attr="server-folder-link-more" data-testid="server-folder-link-more">
                <Plus aria-hidden />
              </Button>
            )}
          </div>
          <FileGrid className={FOLDER_GRID}>
            {folders.map((folder) => (
              <FolderTile key={folder.path} projectId={projectId} folder={folder} onUnlink={place.mayLink ? () => setLeaving(folder) : null} />
            ))}
          </FileGrid>
        </section>
      )
    }
    if (alone) {
      return (
        <EmptyState
          variant="bare"
          icon={Server}
          title={t('place.empty.title')}
          description={t(mayLink ? 'place.empty.admin' : 'place.empty.member')}
          action={
            mayLink ? (
              <Button type="button" onClick={link} data-attr="server-folder-link" data-testid="server-folder-link">
                {t('place.link')}
              </Button>
            ) : undefined
          }
          data-testid="server-folders-empty"
        />
      )
    }
    return mayLink && place.serverName ? <LinkOffer projectId={projectId} serverName={place.serverName} onLink={link} /> : null
  }

  return (
    <>
      {shown()}
      <WhileOpen value={linking}>
        {(_, open) => <LinkFolderDialog projectId={projectId} projectName={projectName} open={open} linked={folders} onLinked={replace} onClose={() => setLinking(false)} />}
      </WhileOpen>
      <WhileOpen value={leaving}>
        {(folder, open) => <UnlinkDialog projectId={projectId} folder={folder} open={open} onClose={() => setLeaving(null)} onUnlinked={replace} />}
      </WhileOpen>
    </>
  )
}

const dismissedKey = (projectId: string): string => `file-server.offer.dismissed:${projectId}`

function LinkOffer({ projectId, serverName, onLink }: { projectId: string; serverName: string; onLink: () => void }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const mounted = useMounted()
  const [dismissed, setDismissed] = useState(false)
  if (!mounted || dismissed || readStored(dismissedKey(projectId)) !== null) return null
  return (
    <SuggestionPanel className="animate-in fade-in-0 duration-snap ease-out motion-reduce:animate-none" data-testid="server-folder-offer">
      <div className="flex min-w-0 items-center gap-2 pl-2">
        <Server className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]">
          {t('place.offer', { name: serverName })}{' '}
          <Button type="button" variant="inline" className="touch-target" onClick={onLink} data-attr="server-folder-link" data-testid="server-folder-link">
            {t('place.link')}
          </Button>
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground size-7 shrink-0"
          onClick={() => {
            writeStored(dismissedKey(projectId), '1')
            setDismissed(true)
          }}
          aria-label={t('place.dismissOffer')}
          title={t('place.dismissOffer')}
          data-attr="server-folder-offer-dismiss"
          data-testid="server-folder-offer-dismiss"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>
    </SuggestionPanel>
  )
}

function FolderTile({ projectId, folder, onUnlink }: { projectId: string; folder: LinkedFolder; onUnlink: (() => void) | null }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const away = isAway(folder)
  return (
    <div className="group min-w-0 p-1.5 phone:py-1" data-testid="server-folder" data-away={away || undefined}>
      <div className="bg-sheet rounded-surface duration-quick group-hover:bg-sheet-hover relative flex min-h-14 items-center gap-3 px-3 py-2 shadow-sm transition-colors ease-out motion-reduce:transition-none">
        <Folder className="text-muted-foreground size-[18px] shrink-0" strokeWidth={1.6} aria-hidden />
        <div className="min-w-0 flex-1">
          <FolderName text={folder.name} className="text-name text-foreground" />
          {away ? (
            <p className="text-muted-foreground mt-0.5 flex items-start gap-1 text-xs">
              <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
              {folder.awaySince ? t('place.awayShort', { since: formatMoment(folder.awaySince, locale) }) : t(folder.problem === 'not_shared' ? 'place.notSharedShort' : 'server.folderUnreachable')}
            </p>
          ) : (
            <p className="text-muted-foreground mt-0.5 truncate text-xs" title={t('place.location', { server: folder.serverName, folder: folder.folder })}>
              {folder.serverName}
            </p>
          )}
        </div>
        <Link href={folderHref(projectId, folder.path)} aria-label={t('place.openFolder', { name: folder.name })} className="rounded-surface focus-visible:ring-ring/50 absolute inset-0 focus-visible:ring-2" data-attr="server-folder-open" />
        {onUnlink && (
          <ActionMenu
            mode="dropdown"
            subject={folder.name}
            entries={[{ type: 'item', id: 'unlink', label: t('place.unlink'), icon: Unlink, onSelect: onUnlink, movesFocus: true, testId: 'server-folder-unlink', attr: 'server-folder-unlink' }]}
            trigger={
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground relative z-[1] -mr-1.5 shrink-0" aria-label={t('place.folderMenu', { name: folder.name })} data-attr="server-folder-menu" data-testid="server-folder-menu">
                <Ellipsis aria-hidden />
              </Button>
            }
          />
        )}
        <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </div>
    </div>
  )
}

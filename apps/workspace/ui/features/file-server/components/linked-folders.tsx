'use client'

import { useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Ellipsis, Folder, Plus, Server, TriangleAlert, Unlink, X } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { SuggestionPanel } from '@/components/ui/suggestion-panel'
import { WhileOpen } from '@/components/ui/while-open'
import { FileGrid, FolderName, readStored, writeStored } from '@/features/documents'
import { useMounted } from '@/hooks/use-mounted'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { serverHref } from '@/shared/navigation/server-href'
import { useAhead } from '../hooks/use-ahead'
import type { FoldersNow } from '../hooks/use-linked-folders'
import { pathSteps } from '../lib/address'
import { readAhead } from '../lib/listings'
import { isAway, type ServerPlace } from '../lib/place'
import { LinkFolderDialog } from './link-folder-dialog'
import { UnlinkDialog } from './unlink-dialog'

const FILE_SERVER_SETTINGS = '/app/organization/file-server'

/** A project's folder is told by its number and its name together, so a tile holds both. */
const WHOLE_NAMES = '[grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr))] md:[grid-template-columns:repeat(auto-fill,minmax(320px,1fr))] phone:gap-y-0'

export interface LinkedFoldersProps {
  projectId: string
  projectName: string
  place: ServerPlace
  now: FoldersNow
}

/** The folders of the office's server that belong to this project, where its own files are. */
export function LinkedFolders({ projectId, projectName, place, now: { folders, replace } }: LinkedFoldersProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const [linking, setLinking] = useState(false)
  const [leaving, setLeaving] = useState<LinkedFolder | null>(null)
  const mayLink = place.mayLink && place.serverName !== null
  const severalServers = new Set(folders.map(({ serverId }) => serverId)).size > 1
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
          <FileGrid className={WHOLE_NAMES}>
            {folders.map((folder) => (
              <FolderTile key={folder.path} projectId={projectId} folder={folder} told={{ server: severalServers, place: folders.length > 1 }} onUnlink={place.mayLink ? () => setLeaving(folder) : null} />
            ))}
          </FileGrid>
        </section>
      )
    }
    if (place.mayConnect) return <ConnectOffer />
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

function LinkOffer({ projectId, serverName, onLink }: { projectId: string; serverName: string; onLink: () => void }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  return (
    <Offer dismissedAs={`file-server.offer.dismissed:${projectId}`}>
      {t('place.offer', { name: serverName })}{' '}
      <Button type="button" variant="inline" className="touch-target" onClick={onLink} data-attr="server-folder-link" data-testid="server-folder-link">
        {t('place.link')}
      </Button>
    </Offer>
  )
}

function ConnectOffer(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Offer dismissedAs="file-server.connect-offer.dismissed">
      {t('place.connectOffer')}{' '}
      <Button asChild variant="inline" className="touch-target" data-attr="server-connect-offer">
        <Link href={FILE_SERVER_SETTINGS} data-testid="server-connect-offer">
          {t('place.connect')}
        </Link>
      </Button>
    </Offer>
  )
}

function Offer({ dismissedAs, children }: { dismissedAs: string; children: ReactNode }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const mounted = useMounted()
  const [dismissed, setDismissed] = useState(false)
  if (!mounted || dismissed || readStored(dismissedAs) !== null) return null
  return (
    <SuggestionPanel className="animate-in fade-in-0 duration-snap ease-out motion-reduce:animate-none" data-testid="server-folder-offer">
      <div className="flex min-w-0 items-center gap-2 pl-2">
        <Server className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]">
          {children}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground size-7 shrink-0"
          onClick={() => {
            writeStored(dismissedAs, '1')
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

interface FolderTileProps {
  projectId: string
  folder: LinkedFolder
  /** What tells this folder from the project's others. */
  told: { server: boolean; place: boolean }
  onUnlink: (() => void) | null
}

function FolderTile({ projectId, folder, told, onUnlink }: FolderTileProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const away = isAway(folder)
  const ahead = useAhead(() => readAhead(projectId, folder.path))
  const above = pathSteps(folder.folder).slice(0, -1).join(' / ')
  const whereabouts = [told.server && folder.serverName, told.place && above].filter(Boolean).join(CLAUSE_JOIN) || t('place.always')
  return (
    <div className="group min-w-0 p-1.5 phone:py-1" data-testid="server-folder" data-away={away || undefined}>
      <div
        className="bg-sheet rounded-surface duration-quick group-hover:bg-sheet-hover relative flex min-h-14 items-center gap-3 py-2 pr-1.5 pl-3 shadow-sm transition-colors ease-out motion-reduce:transition-none"
        onPointerEnter={away ? undefined : ahead.onPointerEnter}
        onPointerLeave={ahead.onPointerLeave}
      >
        <Folder className="text-muted-foreground size-[18px] shrink-0" strokeWidth={1.6} aria-hidden />
        <div className="min-w-0 flex-1">
          <FolderName text={folder.name} className="text-name text-foreground" />
          {away ? (
            <p className="text-muted-foreground mt-0.5 flex items-start gap-1 text-xs">
              <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
              {folder.awaySince ? t('place.awayShort') : t(folder.problem === 'not_shared' ? 'place.notSharedShort' : 'server.folderUnreachable', { folder: folder.name })}
            </p>
          ) : (
            <p className="text-muted-foreground mt-0.5 truncate text-xs" title={t('place.location', { server: folder.serverName, folder: folder.folder })}>
              {whereabouts}
            </p>
          )}
        </div>
        <Link href={serverHref(projectId, folder.path)} aria-label={t('place.openFolder', { name: folder.name })} className="rounded-surface focus-visible:ring-ring/50 absolute inset-0 focus-visible:ring-2" data-attr="server-folder-open" />
        {onUnlink && (
          <ActionMenu
            mode="dropdown"
            subject={folder.name}
            entries={[{ type: 'item', id: 'unlink', label: t('place.unlink'), icon: Unlink, onSelect: onUnlink, movesFocus: true, testId: 'server-folder-unlink', attr: 'server-folder-unlink' }]}
            trigger={
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground relative z-[1] shrink-0" aria-label={t('place.folderMenu', { name: folder.name })} data-attr="server-folder-menu" data-testid="server-folder-menu">
                <Ellipsis aria-hidden />
              </Button>
            }
          />
        )}
      </div>
    </div>
  )
}

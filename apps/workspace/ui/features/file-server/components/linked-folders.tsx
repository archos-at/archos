'use client'

import { useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Ellipsis, Folder, Plus, Server, TriangleAlert, Unlink, X } from 'lucide-react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { askForServerFolder } from '@/adapters/api/file-server-client'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { SuggestionPanel } from '@/components/ui/suggestion-panel'
import { WhileOpen } from '@/components/ui/while-open'
import { FileGrid, FolderName, readStored, writeStored } from '@/features/documents'
import { useMounted } from '@/hooks/use-mounted'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderRequest, LinkedFolder } from '@/lib/file-server/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { serverHref } from '@/shared/navigation/server-href'
import { useAhead } from '../hooks/use-ahead'
import type { FoldersNow } from '../hooks/use-linked-folders'
import { useLikelyFolder } from '../hooks/use-likely-folder'
import { useLinkFolder } from '../hooks/use-link-folder'
import { lastStep, pathSteps } from '../lib/address'
import { readAhead } from '../lib/listings'
import { isAway, isMissing, type ServerPlace } from '../lib/place'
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
  const [linking, setLinking] = useState<{ replaces: LinkedFolder | null } | null>(null)
  const [leaving, setLeaving] = useState<LinkedFolder | null>(null)
  const mayLink = place.mayLink && place.serverName !== null
  const severalServers = new Set(folders.map(({ serverId }) => serverId)).size > 1
  const link = (): void => setLinking({ replaces: null })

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
              <FolderTile key={folder.path} projectId={projectId} folder={folder} told={{ server: severalServers, place: folders.length > 1 }} onUnlink={place.mayLink ? () => setLeaving(folder) : null} onFind={mayLink ? () => setLinking({ replaces: folder }) : null} />
            ))}
          </FileGrid>
        </section>
      )
    }
    if (place.mayConnect) return <ConnectOffer />
    if (place.request) return <AskOffer projectId={projectId} initial={place.request} />
    return mayLink && place.serverName ? <LinkOffer projectId={projectId} serverName={place.serverName} askedBy={place.askedBy} onChoose={link} onLinked={replace} /> : null
  }

  return (
    <>
      {shown()}
      <WhileOpen value={linking}>
        {({ replaces }, open) => <LinkFolderDialog projectId={projectId} projectName={projectName} open={open} linked={folders} replaces={replaces} onLinked={replace} onClose={() => setLinking(null)} />}
      </WhileOpen>
      <WhileOpen value={leaving}>
        {(folder, open) => <UnlinkDialog projectId={projectId} folder={folder} open={open} onClose={() => setLeaving(null)} onUnlinked={replace} />}
      </WhileOpen>
    </>
  )
}

const dismissedKey = (projectId: string): string => `file-server.offer.dismissed:${projectId}`

function useOffer(dismissedAs: string): { shown: boolean; dismiss: () => void } {
  const mounted = useMounted()
  const [dismissed, setDismissed] = useState(false)
  const dismiss = (): void => {
    writeStored(dismissedAs, '1')
    setDismissed(true)
  }
  return { shown: mounted && !dismissed && readStored(dismissedAs) === null, dismiss }
}

function LinkOffer(props: LinkOfferProps): JSX.Element | null {
  const { shown, dismiss } = useOffer([dismissedKey(props.projectId), ...props.askedBy].join(':'))
  return shown ? <OpenOffer {...props} onDismiss={dismiss} /> : null
}

interface LinkOfferProps {
  projectId: string
  serverName: string
  askedBy: readonly string[]
  onChoose: () => void
  onLinked: (now: readonly LinkedFolder[]) => void
}

function OpenOffer({ projectId, serverName, askedBy, onChoose, onLinked, onDismiss }: LinkOfferProps & { onDismiss: () => void }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const { likely, looking } = useLikelyFolder(projectId)
  const { busy, link } = useLinkFolder(projectId, onLinked)
  if (looking) return null
  const asked = askedBy.length > 0 && t(askedBy.length > 1 ? 'place.askedByMore' : 'place.askedBy', { name: askedBy[0], count: askedBy.length - 1, formatted: count(askedBy.length - 1) })
  const offer = likely ? t(likely.sure ? 'place.offerLikely' : 'place.offerPossible', { folder: likely.folder.name, name: likely.server.name }) : t('place.offer', { name: serverName })
  return (
    <OfferPanel text={[asked, offer].filter(Boolean).join(' ')} onDismiss={onDismiss}>
      {likely && (
        <Button type="button" size="sm" variant="secondary" loading={busy !== null} onClick={() => void link(likely.server.id, likely.folder)} title={likely.folder.folder} data-attr="server-folder-offer-take" data-testid="server-folder-offer-take">
          {t('place.offerTake')}
        </Button>
      )}
      <Button type="button" variant="inline" className="touch-target" onClick={onChoose} data-attr="server-folder-link" data-testid="server-folder-link">
        {t(likely ? 'place.offerOther' : 'place.link')}
      </Button>
    </OfferPanel>
  )
}

function AskOffer({ projectId, initial }: { projectId: string; initial: FolderRequest }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { shown, dismiss } = useOffer(`file-server.ask.dismissed:${projectId}`)
  const [{ asked }, setRequest] = useState(initial)
  const [asking, setAsking] = useState(false)
  const ask = async (): Promise<void> => {
    setAsking(true)
    try {
      setRequest(await askForServerFolder(projectId))
    } catch (error) {
      toast.error(t(error instanceof ApiRequestError && error.reason === 'nobody_to_ask' ? 'place.nobodyToAsk' : 'place.askFailed'))
    } finally {
      setAsking(false)
    }
  }
  if (!shown) return null
  return (
    <OfferPanel text={t(asked ? 'place.asked' : 'place.askOffer')} onDismiss={dismiss}>
      {!asked && (
        <Button type="button" size="sm" variant="secondary" loading={asking} onClick={() => void ask()} data-attr="server-folder-ask" data-testid="server-folder-ask">
          {t('place.askAdministrator')}
        </Button>
      )}
    </OfferPanel>
  )
}

function ConnectOffer(): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { shown, dismiss } = useOffer('file-server.connect-offer.dismissed')
  if (!shown) return null
  return (
    <OfferPanel text={t('place.connectOffer')} onDismiss={dismiss}>
      <Button asChild variant="inline" className="touch-target" data-attr="server-connect-offer">
        <Link href={FILE_SERVER_SETTINGS} data-testid="server-connect-offer">
          {t('place.connect')}
        </Link>
      </Button>
    </OfferPanel>
  )
}

function OfferPanel({ text, onDismiss, children }: { text: string; onDismiss: () => void; children: ReactNode }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <SuggestionPanel className="animate-in fade-in-0 duration-snap ease-out motion-reduce:animate-none" data-testid="server-folder-offer">
      <div className="flex min-w-0 items-center gap-2 pl-2">
        <Server className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <p className="min-w-0 flex-1 basis-60 text-pretty [overflow-wrap:anywhere]" role="status">{text}</p>
          <div className="flex shrink-0 items-center gap-3">{children}</div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground size-7 shrink-0"
          onClick={onDismiss}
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
  onFind: (() => void) | null
}

function FolderTile({ projectId, folder, told, onUnlink, onFind }: FolderTileProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const away = isAway(folder)
  const missing = isMissing(folder)
  const ahead = useAhead(() => readAhead(projectId, folder.path))
  const above = pathSteps(folder.folder).slice(0, -1).join(' / ')
  const current = lastStep(folder.folder)
  const renamed = !folder.name.startsWith(current)
  const whereabouts = [renamed && t('place.nowCalled', { name: current }), told.server && folder.serverName, told.place && above].filter(Boolean).join(CLAUSE_JOIN) || t('place.always')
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
          {away || missing ? (
            <p className="text-muted-foreground mt-0.5 flex items-start gap-1 text-xs">
              <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
              {missing ? t('place.missingShort') : folder.awaySince ? t('place.awayShort') : t(folder.problem === 'not_shared' ? 'place.notSharedShort' : 'server.folderUnreachable', { folder: folder.name })}
            </p>
          ) : (
            <p className="text-muted-foreground mt-0.5 truncate text-xs" title={t('place.location', { server: folder.serverName, folder: folder.folder })}>
              {whereabouts}
            </p>
          )}
        </div>
        <Link href={serverHref(projectId, folder.path)} aria-label={t('place.openFolder', { name: folder.name })} className="rounded-surface focus-visible:ring-ring/50 absolute inset-0 focus-visible:ring-2" data-attr="server-folder-open" />
        {missing && onFind && (
          <Button type="button" variant="secondary" size="sm" className="relative z-[1] shrink-0" onClick={onFind} data-attr="server-folder-find" data-testid="server-folder-find">
            {t('place.find')}
          </Button>
        )}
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

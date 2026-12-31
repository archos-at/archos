'use client'

import { useMemo, useRef, useState, type JSX } from 'react'
import { ArrowLeft, Check, ChevronRight, File, Folder } from 'lucide-react'
import { listFileServers } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { LoadError } from '@/components/ui/load-error'
import { ROW_HAIRLINE, ROW_REVEAL } from '@/components/ui/row-hairline'
import { SearchField } from '@/components/ui/search-field'
import { SectionLabel } from '@/components/ui/section-label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, FolderToLink, LinkedFolder } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useFoldersToLink } from '../hooks/use-folders-to-link'
import { useLinkFolder } from '../hooks/use-link-folder'
import type { LikelyFolder } from '../hooks/use-likely-folder'
import { useLoaded } from '../hooks/use-loaded'
import { usePeopleWithAccess } from '../hooks/use-people-with-access'
import { lastStep, pathSteps } from '../lib/address'
import { FoldersMissing } from './folders-missing'
import { WholeFolderDialog } from './whole-folder-dialog'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { changedLast, likelyFor, onlySorts } from '../lib/matching'

export interface LinkFolderDialogProps {
  projectId: string
  projectName: string
  open: boolean
  linked: readonly LinkedFolder[]
  /** The missing folder that the chosen one is. */
  replaces: LinkedFolder | null
  /** The folder it opens at, to be looked into before it is assigned. */
  start?: Pick<LikelyFolder, 'server' | 'folder'>
  /** Who waits for the folder and is told once it is there. */
  askedBy: readonly string[]
  onLinked: (now: readonly LinkedFolder[]) => void
  onClose: () => void
}

export function LinkFolderDialog({ projectName, open, onClose, ...rest }: LinkFolderDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { data, problem, reload } = useLoaded('servers', listFileServers)
  const [picked, setPicked] = useState<string | null>(rest.start?.server.id ?? null)
  const people = usePeopleWithAccess(rest.projectId)
  const servers = data?.servers ?? []
  const server = servers.find(({ id }) => id === (picked ?? rest.replaces?.serverId)) ?? servers.find(({ connected }) => connected) ?? servers[0]
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)] sm:h-[min(40rem,calc(100dvh-4rem))]" fullScreenOnMobile data-testid="server-folder-link-dialog">
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug [overflow-wrap:anywhere]">{rest.replaces ? t('linking.findTitle', { name: rest.replaces.name }) : t('linking.title', { project: projectName })}</DialogTitle>
          <DialogDescription>{rest.replaces ? t('linking.findDescription') : people ? t('place.offerOpensTo', { names: people.names }) : t('linking.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4">
          {servers.length > 1 && server && (
            <Select value={server.id} onValueChange={setPicked}>
              <SelectTrigger aria-label={t('linking.server')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {servers.map(({ id, name }) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {server ? <Folders key={server.id} server={server} projectName={projectName} onClose={onClose} {...rest} /> : problem ? <LoadError title={t('loadError')} onRetry={reload} /> : <LoadingRows />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

type FoldersProps = Pick<LinkFolderDialogProps, 'projectId' | 'projectName' | 'linked' | 'replaces' | 'start' | 'askedBy' | 'onLinked' | 'onClose'> & { server: FileServerView }

function Folders({ server, projectId, projectName, linked, replaces, start, askedBy, onLinked, onClose }: FoldersProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [trail, setTrail] = useState<readonly string[]>(() => (start?.server.id === server.id ? [start.folder.folder] : []))
  const [query, setQuery] = useState('')
  const linking = useLinkFolder({ id: projectId, name: projectName }, onLinked, askedBy)
  const { busy } = linking
  const list = useRef<HTMLDivElement>(null)
  const place = trail.at(-1) ?? ''
  const { data, problem, reload } = useFoldersToLink(server.id, place, server.connected)
  const likely = useMemo(() => likelyFor(projectId, data?.groups.flatMap(({ folders }) => folders) ?? []), [data, projectId])

  const goTo = (next: readonly string[]): void => {
    setTrail(next)
    setQuery('')
    list.current?.focus()
  }
  const link = async (folder: Pick<FolderToLink, 'folder' | 'name'>): Promise<void> => {
    const done = await linking.link(server.id, folder, replaces?.serverId === server.id ? replaces.folder : undefined)
    if (done === 'linked') onClose()
    if (done === 'look-inside') goTo([...trail, folder.folder])
  }
  const isLinkedHere = (folder: string): boolean => linked.some((one) => one.serverId === server.id && one.folder === folder)
  const row = (folder: FolderToLink, first = false): JSX.Element => (
    <FolderRow
      key={folder.folder}
      folder={folder}
      first={first}
      state={isLinkedHere(folder.folder) ? 'linked' : busy === folder.folder ? 'busy' : 'free'}
      blocked={busy !== null}
      projectId={projectId}
      place={place}
      onOpen={() => goTo([...trail, folder.folder])}
      onLink={place === '' || replaces ? () => void link(folder) : null}
    />
  )

  if (!data) {
    if (!problem) return <LoadingRows />
    if (server.connected) return <LoadError title={t('matching.loadError')} onRetry={reload} />
    return (
      <p role="status" className="text-muted-foreground text-sm text-pretty">
        {t(server.signedOff ? 'matching.signedOff' : 'matching.away', { name: server.name })}
      </p>
    )
  }
  const suggested = query.trim() === '' ? likely : []
  const latest = query.trim() === '' && place === '' ? changedLast(data.groups.flatMap(({ folders }) => folders).filter((folder) => !likely.includes(folder) && folder.linkedTo.length === 0)) : []
  const onTop = new Set([...suggested, ...latest])
  const groups = data.groups.map(({ within, folders }) => ({ within, folders: folders.filter((folder) => !onTop.has(folder) && (!onlySorts(folder) || query.trim() !== '') && matchesEveryWord([folder.name], query)) })).filter(({ folders }) => folders.length > 0)
  const files = data.files.filter((name) => matchesEveryWord([name], query))
  return (
    <>
      <SearchField className="flex-none" value={query} onChange={setQuery} label={t('linking.search')} placeholder={t('linking.search')} clearLabel={t('matching.clearSearch')} />
      {place !== '' && (
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5 shrink-0"
            onClick={() => goTo(trail.slice(0, -1))}
            aria-label={trail.length > 1 ? t('matching.back', { name: lastStep(trail[trail.length - 2]) }) : t('linking.start')}
            data-attr="server-folder-link-back"
          >
            <ArrowLeft aria-hidden />
          </Button>
          <p className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{place}</p>
          {!isLinkedHere(place) && (
            <Button type="button" size="sm" className="shrink-0" loading={busy === place} disabled={busy !== null && busy !== place} onClick={() => void link({ folder: place, name: lastStep(place) })} data-attr="server-folder-link-here" data-testid="server-folder-link-here">
              {t('linking.linkHere')}
            </Button>
          )}
        </div>
      )}
      <div ref={list} tabIndex={-1} className="-mx-1 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto overscroll-contain px-1 outline-none!">
        {suggested.length > 0 && (
          <section aria-label={t('linking.likely')} data-testid="server-folder-likely">
            <SectionLabel as="h3" className="px-0">
              {t('linking.likely')}
            </SectionLabel>
            <ul>{suggested.map((folder, at) => row(folder, at === 0))}</ul>
          </section>
        )}
        {latest.length > 0 && (
          <section aria-label={t('linking.latest')} data-testid="server-folder-latest">
            <SectionLabel as="h3" className="px-0">
              {t('linking.latest')}
            </SectionLabel>
            <ul>{latest.map((folder) => row(folder))}</ul>
          </section>
        )}
        {groups.map(({ within, folders }) => (
          <section key={within?.folder ?? ''} aria-label={within?.name ?? t('matching.list')}>
            {within && (
              <SectionLabel as="h3" className="px-0">
                {within.name}
              </SectionLabel>
            )}
            <ul>{folders.map((folder) => row(folder))}</ul>
          </section>
        ))}
        {groups.length === 0 && onTop.size === 0 && files.length === 0 && (
          <p role="status" className="text-muted-foreground py-4 text-sm">
            {t(query.trim() ? 'linking.none' : 'matching.empty.folder')}
          </p>
        )}
        {files.length > 0 && (
          <section aria-label={t('linking.files')} data-testid="server-folder-files">
            <SectionLabel as="h3" className="px-0">
              {t('linking.files')}
            </SectionLabel>
            <ul className="text-meta text-muted-foreground flex flex-col gap-1 pt-1">
              {files.map((name) => (
                <li key={name} className="flex items-start gap-3 [overflow-wrap:anywhere]">
                  <File className="mt-px size-4 shrink-0" strokeWidth={1.6} aria-hidden />
                  {name}
                </li>
              ))}
            </ul>
          </section>
        )}
        <FoldersMissing listed={data} />
      </div>
      <WholeFolderDialog asking={linking.whole} />
    </>
  )
}

interface FolderRowProps {
  folder: FolderToLink
  first: boolean
  state: 'free' | 'busy' | 'linked'
  blocked: boolean
  projectId: string
  place: string
  onOpen: () => void
  onLink: (() => void) | null
}

function FolderRow({ folder, first, state, blocked, projectId, place, onOpen, onLink }: FolderRowProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const elsewhere = folder.linkedTo.filter((project) => project.projectId !== projectId).map(({ projectName }) => projectName)
  const way = pathSteps(folder.folder).slice(Math.max(1, pathSteps(place).length), -1).join(' / ')
  const facts = [
    way,
    folder.holds !== null && t('matching.holds', { count: folder.holds, formatted: count(folder.holds) }),
    folder.files !== null && t('place.items', { count: folder.files, formatted: count(folder.files) }),
    folder.modified && t('matching.changed', { when: formatRelativeTime(folder.modified, locale) }),
    elsewhere.length > 0 && t(elsewhere.length > 1 ? 'linking.linkedElsewhereMore' : 'linking.linkedElsewhere', { project: elsewhere[0], count: elsewhere.length - 1 }),
  ].filter(Boolean)
  return (
    <li className={cn(ROW_HAIRLINE, 'group/row flex items-center gap-3 py-2.5 [--row-text:1.875rem]')} data-testid="server-folder-to-link">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Folder className="text-muted-foreground mt-px size-[18px] shrink-0" strokeWidth={1.6} aria-hidden />
        <div className="min-w-0">
          <button
            type="button"
            onClick={onOpen}
            aria-label={t('matching.openFolder', { name: folder.name })}
            className={cn('text-name touch-target rounded-inline flex max-w-full items-center gap-1 text-left underline-offset-[3px] hover:underline', FOCUS_RING)}
            data-attr="server-folder-link-open"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{folder.name}</span>
            <ChevronRight className={cn('text-muted-foreground size-3.5 shrink-0', ROW_REVEAL)} aria-hidden />
          </button>
          {facts.length > 0 && <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{facts.join(CLAUSE_JOIN)}</p>}
        </div>
      </div>
      {state === 'linked' ? (
        <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-sm">
          <Check className="text-success size-4" aria-hidden />
          {t('linking.linked')}
        </span>
      ) : onLink && (
        <Button
          type="button"
          variant={first ? 'default' : 'ghost'}
          size="sm"
          className={cn('shrink-0', !first && '-mr-3.5')}
          loading={state === 'busy'}
          disabled={blocked && state !== 'busy'}
          onClick={onLink}
          aria-label={t('linking.linkNamed', { name: folder.name })}
          data-attr="server-folder-link-take"
          data-testid="server-folder-link-take"
        >
          {t('linking.link')}
        </Button>
      )}
    </li>
  )
}

function LoadingRows(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div role="status" aria-label={t('matching.loading')} className="flex flex-col gap-3">
      {[0, 1, 2, 3, 4].map((row) => (
        <Skeleton key={row} className="h-11 w-full" />
      ))}
    </div>
  )
}

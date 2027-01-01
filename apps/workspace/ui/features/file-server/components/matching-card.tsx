'use client'

import { useMemo, useRef, useState, type JSX, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { listProjects } from '@/adapters/api/projects-client'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadError } from '@/components/ui/load-error'
import { SearchField } from '@/components/ui/search-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { LINKS_AT_ONCE } from '@/lib/file-server/folder-links'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { useFoldersToLink } from '../hooks/use-folders-to-link'
import { useLinking } from '../hooks/use-linking'
import { useLoaded } from '../hooks/use-loaded'
import { useWholeFolder } from '../hooks/use-whole-folder'
import { lastStep } from '../lib/address'
import { isLinked, isMatchView, latestOf, linksToMake, MATCH_VIEWS, onlySorts, outOfSight, withLinks, type Choices, type ExistingProject, type MatchView, type ProjectChoice } from '../lib/matching'
import { FoldersMissing } from './folders-missing'
import { LinkBar, ReadyBar, type Ready } from './link-bar'
import { LinkedList } from './linked-list'
import { OpenFolders } from './open-folders'
import { WholeFolderDialog } from './whole-folder-dialog'

const NO_PROJECTS: readonly ExistingProject[] = []

export interface MatchingCardProps {
  ref?: Ref<HTMLDivElement>
  servers: readonly FileServerView[]
  /** Which one is matched, where there are several. */
  picked: string | null
  onPick: (serverId: string) => void
  /** Reads the servers again: their links are what this card goes by. */
  onChanged: () => Promise<void>
}

export function MatchingCard({ ref, servers, picked, onPick, onChanged }: MatchingCardProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const server = servers.find(({ id }) => id === picked) ?? servers[0]
  const supplied = useMemo(() => new Set(servers.flatMap(({ links }) => links.filter(({ missing }) => !missing).map(({ projectId }) => projectId))), [servers])
  if (!server) return null
  return (
    <Card ref={ref} tabIndex={-1} className="outline-none!" data-testid="file-server-matching">
      <CardHeader>
        <CardTitle className="text-section">{t('matching.title')}</CardTitle>
        <CardDescription className="max-w-xl">{t('matching.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {servers.length > 1 && (
          <Select value={server.id} onValueChange={onPick}>
            <SelectTrigger className="w-full sm:w-72" aria-label={t('linking.server')} data-testid="file-server-matching-server">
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
        <Matching key={server.id} server={server} supplied={supplied} onChanged={onChanged} />
      </CardContent>
    </Card>
  )
}

function Matching({ server, supplied, onChanged }: { server: FileServerView; supplied: ReadonlySet<string>; onChanged: () => Promise<void> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const [trail, setTrail] = useState<readonly string[]>([])
  const [wanted, setView] = useState<MatchView>('open')
  const [query, setQuery] = useState('')
  const [choices, setChoices] = useState<Choices>(() => new Map())
  const [ready, setReady] = useState<Ready | null>(null)
  const [made, setMade] = useState<ReadonlySet<string>>(() => new Set())
  const list = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const view = server.links.length > 0 ? wanted : 'open'
  const place = trail.at(-1) ?? ''
  const listed = useFoldersToLink(server.id, place, server.connected)
  const projects = useLoaded('projects', (signal) => listProjects({ signal }))
  const whole = useWholeFolder()
  const linking = useLinking(server.id, whole.ask)

  useHeightGlide(list, listed.data ? 'folders' : listed.problem ? 'trouble' : 'loading')

  const folders = useMemo(() => withLinks((listed.data?.groups ?? []).flatMap((group) => group.folders), server.links, supplied), [listed.data, server.links, supplied])
  const links = useMemo(() => linksToMake(folders, choices).slice(0, LINKS_AT_ONCE), [folders, choices])
  const counts: Record<MatchView, number> = { open: folders.filter((folder) => !isLinked(folder) && !onlySorts(folder)).length, linked: server.links.length }

  const choose = ({ folder }: FolderToLink, project: ProjectChoice | null): void => setChoices((now) => new Map([...now, [folder, project]]))
  const goTo = (next: readonly string[]): void => {
    setTrail(next)
    setQuery('')
    list.current?.focus()
  }

  const linkThem = async (): Promise<void> => {
    const { linked, failed, made: projectsMade, created, left } = await linking.link(links)
    await Promise.all([onChanged(), projectsMade.size > 0 && projects.reload()])
    if (projectsMade.size > 0) router.refresh()
    setChoices((now) => new Map([...now].flatMap(([folder, project]) => (linked.has(folder) ? [] : [[folder, left.has(folder) ? null : (project && projectsMade.get(project.name)) ?? project]]))))
    const latest = latestOf(folders.filter(({ folder }) => linked.has(folder)))
    const project = latest && linked.get(latest.folder)
    setMade(new Set(linked.keys()))
    if (project && failed.size === 0 && folders.every((folder) => isLinked(folder) || onlySorts(folder) || linked.has(folder.folder))) setView('linked')
    setReady(project ? { project, links: [...linked].map(([folder, { id }]) => ({ folder, projectId: id })), created } : null)
    const lookedInto = [...left].find(([, answer]) => answer === 'look-inside')?.[0]
    if (lookedInto) goTo([...trail, lookedInto])
    if (failed.size > 0) toast.error(linked.size === 0 ? t('matching.allFailed') : t('matching.someFailed', { count: failed.size, formatted: count(failed.size) }))
  }

  const undo = async (made: Ready): Promise<void> => {
    const { stillLinked: left, deleted, kept } = await linking.undo(made)
    await Promise.all([onChanged(), deleted > 0 && projects.reload()])
    if (deleted > 0) router.refresh()
    setChoices((now) => new Map([...now, ...made.links.filter(({ folder }) => !left.has(folder)).map(({ folder }) => [folder, null] as const)]))
    setMade(new Set())
    setView('open')
    setReady(null)
    list.current?.focus()
    if (left.size > 0) toast.error(t('matching.undoFailed', { count: left.size, formatted: count(left.size) }))
    else {
      const said = [t('matching.undone', { count: made.links.length, formatted: count(made.links.length) }), deleted > 0 && t('matching.projectsDeleted', { count: deleted, formatted: count(deleted) })]
      toast.success(said.filter(Boolean).join(' '))
    }
    if (kept > 0) toast.warning(t('matching.projectsKept', { count: kept, formatted: count(kept) }))
  }

  const body = (): JSX.Element => {
    if (view === 'linked') return <LinkedList server={server} first={made} query={query} onChanged={onChanged} />
    if (listed.data) {
      return (
        <>
          <OpenFolders
            key={place}
            folders={folders}
            sharedFolders={server.folders.length}
            query={query}
            choices={choices}
            projects={projects.data?.map(({ id, name }) => ({ id, name })) ?? NO_PROJECTS}
            failed={linking.failed}
            onChoose={choose}
            onOpen={({ folder }) => goTo([...trail, folder])}
          />
          <FoldersMissing listed={listed.data} className="pt-4" />
        </>
      )
    }
    if (!listed.problem) return <LoadingRows />
    return server.connected ? (
      <LoadError title={t('matching.loadError')} onRetry={listed.reload} />
    ) : (
      <p className="text-muted-foreground py-6 text-sm text-pretty" role="status" data-testid="file-server-matching-away">
        {t(server.signedOff ? 'matching.signedOff' : 'matching.away', { name: server.name })}
      </p>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {server.links.length > 0 && (
          <ToggleGroup type="single" segmented size="sm" value={view} onValueChange={(next) => isMatchView(next) && setView(next)} aria-label={t('matching.viewLabel')}>
            {MATCH_VIEWS.map((one) => (
              <ToggleGroupItem key={one} value={one} data-testid={`file-server-view-${one}`}>
                {t(`matching.views.${one}`)}
                {(one === 'linked' || listed.data) && <span className="text-muted-foreground ml-1.5 tabular-nums">{count(counts[one])}</span>}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <SearchField className="min-w-48 flex-1" size="sm" value={query} onChange={setQuery} label={t('matching.search')} placeholder={t('matching.search')} clearLabel={t('matching.clearSearch')} />
      </div>
      {projects.problem !== null && !projects.data && <LoadError title={t('matching.projectsError')} onRetry={projects.reload} />}
      {place !== '' && view === 'open' && (
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5 shrink-0"
            onClick={() => goTo(trail.slice(0, -1))}
            aria-label={trail.length > 1 ? t('matching.back', { name: lastStep(trail[trail.length - 2]) }) : t('matching.start', { name: server.name })}
            data-attr="file-server-folder-back"
            data-testid="file-server-folder-back"
          >
            <ArrowLeft aria-hidden />
          </Button>
          <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{place}</p>
        </div>
      )}
      <div ref={list} tabIndex={-1} className="@container outline-none!" aria-busy={listed.loading && !listed.data}>
        {body()}
      </div>
      {view === 'open' && listed.data && links.length > 0 && <LinkBar links={links} unseen={outOfSight(links, folders, choices, query)} onShowAll={query.trim() ? () => setQuery('') : null} linking={linking} onLink={() => void linkThem()} />}
      {ready && links.length === 0 && <ReadyBar ready={ready} undoing={linking.running} onUndo={() => void undo(ready)} />}
      <WholeFolderDialog asking={whole} />
    </>
  )
}

function LoadingRows(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div role="status" aria-label={t('matching.loading')} className="animate-in fade-in-0 flex flex-col gap-3 fill-mode-backwards py-1 delay-300 motion-reduce:animate-none">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  )
}

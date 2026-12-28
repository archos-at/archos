'use client'

import { useMemo, useRef, useState, type JSX, type Ref } from 'react'
import Link from 'next/link'
import { ArrowLeft, FolderInput } from 'lucide-react'
import { toast } from 'sonner'
import { unlinkServerFolder } from '@/adapters/api/file-server-client'
import { listProjects } from '@/adapters/api/projects-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadError } from '@/components/ui/load-error'
import { SearchField } from '@/components/ui/search-field'
import { SectionLabel } from '@/components/ui/section-label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { LINKS_AT_ONCE } from '@/lib/file-server/folder-links'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { useFoldersToLink } from '../hooks/use-folders-to-link'
import { useLinking } from '../hooks/use-linking'
import { useLoaded } from '../hooks/use-loaded'
import { lastStep } from '../lib/address'
import { chosenProject, isLinked, isMatchView, isOpenIn, linksToMake, MATCH_VIEWS, withLinks, type Choices, type MatchView, type ProjectChoice } from '../lib/matching'
import { LinkedRow, MatchingRow } from './matching-row'

const SHOWN_AT_ONCE = 200
const NO_PROJECTS: readonly ProjectChoice[] = []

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
  if (!server) return null
  return (
    <Card ref={ref} tabIndex={-1} className="scroll-mt-6 outline-none!" data-testid="file-server-matching">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FolderInput className="text-muted-foreground size-4" aria-hidden />
          {t('matching.title')}
        </CardTitle>
        <CardDescription>{t('matching.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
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
        <Matching key={server.id} server={server} onChanged={onChanged} />
      </CardContent>
    </Card>
  )
}

function Matching({ server, onChanged }: { server: FileServerView; onChanged: () => Promise<void> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const [trail, setTrail] = useState<readonly string[]>([])
  const [view, setView] = useState<MatchView>('open')
  const [query, setQuery] = useState('')
  const [choices, setChoices] = useState<Choices>(() => new Map())
  const [shown, setShown] = useState(SHOWN_AT_ONCE)
  const list = useRef<HTMLDivElement>(null)
  const place = trail.at(-1) ?? ''
  const listed = useFoldersToLink(server.id, place, server.connected)
  const projects = useLoaded('projects', (signal) => listProjects({ signal }))
  const linking = useLinking(server.id)

  const groups = useMemo(() => (listed.data?.groups ?? []).map((group) => ({ ...group, folders: withLinks(group.folders, server.links) })), [listed.data, server.links])
  const folders = useMemo(() => groups.flatMap((group) => group.folders), [groups])
  const links = useMemo(() => linksToMake(folders, choices).slice(0, LINKS_AT_ONCE), [folders, choices])
  const counts: Record<MatchView, number> = {
    open: folders.filter((folder) => isOpenIn(folder, 'open')).length,
    unmatched: folders.filter((folder) => isOpenIn(folder, 'unmatched')).length,
    linked: server.links.length,
  }

  const choose = (folder: FolderToLink, project: ProjectChoice | null): void => setChoices((now) => new Map(now).set(folder.folder, project))
  const goTo = (next: readonly string[]): void => {
    setTrail(next)
    setQuery('')
    setShown(SHOWN_AT_ONCE)
    list.current?.focus()
  }
  const show = (next: string): void => {
    if (!isMatchView(next)) return
    setView(next)
    setShown(SHOWN_AT_ONCE)
  }

  const linkThem = async (): Promise<void> => {
    const { linked, failed } = await linking.link(links)
    await onChanged()
    setChoices((now) => new Map([...now].filter(([folder]) => !linked.has(folder))))
    if (linked.size > 0) toast.success(t('matching.done', { count: linked.size, formatted: count(linked.size) }))
    if (failed.size > 0) toast.error(linked.size === 0 ? t('matching.allFailed') : t('matching.someFailed', { count: failed.size, formatted: count(failed.size) }))
    if (failed.size === 0) list.current?.focus()
  }

  if (projects.data?.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 text-sm" data-testid="file-server-no-projects">
        <p className="text-pretty">{t('matching.noProjects')}</p>
        <Button asChild variant="secondary" size="sm" data-attr="file-server-to-projects">
          <Link href="/app/projects">{t('matching.toProjects')}</Link>
        </Button>
      </div>
    )
  }

  const body = (): JSX.Element => {
    if (view === 'linked') return <LinkedList server={server} query={query} onChanged={onChanged} />
    if (!listed.data) {
      if (!listed.problem) return <LoadingRows />
      return server.connected ? (
        <LoadError title={t('matching.loadError')} onRetry={listed.reload} />
      ) : (
        <p className="text-muted-foreground py-6 text-sm text-pretty" role="status" data-testid="file-server-matching-away">
          {t('matching.away', { name: server.name })}
        </p>
      )
    }
    const found = groups
      .map(({ within, folders: inside }) => ({
        within,
        folders: inside.filter((folder) => isOpenIn(folder, view) && matchesEveryWord([folder.name, chosenProject(folder, choices)?.name], query)),
      }))
      .filter(({ folders: inside }) => inside.length > 0)
    if (found.length === 0) {
      return (
        <p className="text-muted-foreground py-6 text-sm" role="status" data-testid="file-server-matching-empty">
          {t(query.trim() ? 'matching.empty.search' : folders.length === 0 ? 'matching.empty.folder' : `matching.empty.${view}`)}
        </p>
      )
    }
    let left = shown
    return (
      <div className="flex flex-col gap-6">
        {found.map(({ within, folders: inside }) => {
          const here = inside.slice(0, left)
          left -= here.length
          if (here.length === 0) return null
          return (
            <section key={within?.folder ?? ''} aria-label={within?.name ?? t('matching.list')}>
              {within && (
                <SectionLabel as="h3" className="px-0">
                  {within.name}
                </SectionLabel>
              )}
              <ul className="flex flex-col">
                {here.map((folder) => (
                  <MatchingRow
                    key={folder.folder}
                    folder={folder}
                    chosen={chosenProject(folder, choices)}
                    suggested={!choices.has(folder.folder) && chosenProject(folder, choices) !== null}
                    failed={linking.failed.has(folder.folder)}
                    projects={projects.data ?? NO_PROJECTS}
                    onChoose={(project) => choose(folder, project)}
                    onOpen={() => goTo([...trail, folder.folder])}
                  />
                ))}
              </ul>
            </section>
          )
        })}
        {found.reduce((all, { folders: inside }) => all + inside.length, 0) > shown && (
          <Button type="button" variant="secondary" size="sm" className="self-center" onClick={() => setShown(shown + SHOWN_AT_ONCE)} data-attr="file-server-folders-more">
            {t('matching.more')}
          </Button>
        )}
        {!listed.data.complete && <p className="text-meta text-muted-foreground">{t('matching.incomplete')}</p>}
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" segmented size="sm" value={view} onValueChange={show} aria-label={t('matching.viewLabel')}>
          {MATCH_VIEWS.map((one) => (
            <ToggleGroupItem key={one} value={one} data-testid={`file-server-view-${one}`}>
              {t(`matching.views.${one}`)}
              {(one === 'linked' || listed.data) && <span className="text-muted-foreground ml-1.5 tabular-nums">{count(counts[one])}</span>}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <SearchField className="min-w-48 flex-1" size="sm" value={query} onChange={setQuery} label={t('matching.search')} placeholder={t('matching.search')} clearLabel={t('matching.clearSearch')} />
      </div>
      {projects.problem !== null && !projects.data && <LoadError title={t('matching.projectsError')} onRetry={projects.reload} />}
      {place !== '' && view !== 'linked' && (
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
      <div ref={list} tabIndex={-1} className="outline-none!" aria-busy={listed.loading && !listed.data}>
        {body()}
      </div>
      {view !== 'linked' && listed.data && folders.some((folder) => !isLinked(folder)) && (
        <div className="bg-card scroll-edge-bottom sticky bottom-0 z-20 -mx-6 -mb-5 flex flex-col gap-3 rounded-b-surface px-6 pt-3 pb-5 sm:flex-row sm:items-center sm:justify-between" data-testid="file-server-link-bar">
          <p className="text-sm text-pretty" role="status">
            {links.length === 0 ? (
              <span className="text-muted-foreground">{t('matching.readyNone')}</span>
            ) : (
              <>
                <span className="font-medium">{t('matching.ready', { count: links.length, formatted: count(links.length) })}</span>{' '}
                <span className="text-muted-foreground max-sm:hidden">{t('matching.readyHint')}</span>
              </>
            )}
          </p>
          <BusyButton
            type="button"
            className="shrink-0"
            busy={linking.running}
            busyLabel={t('matching.linking')}
            disabled={links.length === 0}
            onClick={() => void linkThem()}
            data-attr="file-server-link-all"
            data-testid="file-server-link-all"
          >
            {t('matching.link', { count: links.length, formatted: count(links.length) })}
          </BusyButton>
        </div>
      )}
    </>
  )
}

function LinkedList({ server, query, onChanged }: { server: FileServerView; query: string; onChanged: () => Promise<void> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [busy, setBusy] = useState<string | null>(null)
  const keyOf = ({ folder, projectId }: FileServerView['links'][number]): string => JSON.stringify([folder, projectId])
  const unlink = async (link: FileServerView['links'][number]): Promise<void> => {
    const names = { folder: lastStep(link.folder), project: link.projectName }
    setBusy(keyOf(link))
    try {
      await unlinkServerFolder(link.projectId, { serverId: server.id, folder: link.folder })
      await onChanged()
      toast.success(t('matching.unlinked', names))
    } catch {
      toast.error(t('matching.unlinkFailed'))
    } finally {
      setBusy(null)
    }
  }
  const found = server.links.filter(({ folder, projectName }) => matchesEveryWord([folder, projectName], query))
  if (found.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-sm" role="status">
        {t(query.trim() ? 'matching.empty.search' : 'matching.empty.linked')}
      </p>
    )
  }
  return (
    <ul className="flex flex-col">
      {found.map((link) => (
        <LinkedRow key={keyOf(link)} link={link} busy={busy === keyOf(link)} onUnlink={() => void unlink(link)} />
      ))}
    </ul>
  )
}

function LoadingRows(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div role="status" aria-label={t('matching.loading')} className="flex flex-col gap-3 py-1">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  )
}

'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronRight, FolderInput, FolderX, MessageSquareText, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { findServerFile, listServerFiles, type ServerEntry } from '@/adapters/api/file-server-client'
import { Arrival } from '@/components/motion/height-arrival'
import { ProjectSectionActions, ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { useSectionPlaceRoot } from '@/components/shell/section-place'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { LoadError } from '@/components/ui/load-error'
import { LoadMore } from '@/components/ui/load-more'
import { SearchField } from '@/components/ui/search-field'
import { Skeleton } from '@/components/ui/skeleton'
import { WhileOpen } from '@/components/ui/while-open'
import { documentFilesHref, locusOfAddress, TOOL_ROW_SEARCH_CLASS, usePhoneLayout } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { navCopy } from '@/i18n/namespaces/nav'
import { PRODUCT_NAME } from '@/lib/brand'
import { KEEP_RUN_MAX, type LinkedFolder } from '@/lib/file-server/wire'
import { formatMomentNamingToday } from '@/lib/format'
import { cn } from '@/lib/utils'
import { askHref } from '@/shared/navigation/ask-href'
import { SEEN_FROM_PARAM } from '@/shared/navigation/server-href'
import { useCopyRunEnd } from '../hooks/use-copy-runs'
import { useDownload } from '../hooks/use-download'
import { useKeep } from '../hooks/use-keep'
import { useLinkedFolders } from '../hooks/use-linked-folders'
import { useServerAddress, type ServerSteps } from '../hooks/use-server-address'
import { useServerFolder } from '../hooks/use-server-folder'
import { filesHref, lastStep, placesAbove, stepsBelowMount } from '../lib/address'
import { standingOf, type Keeping } from '../lib/keeping'
import { readAhead } from '../lib/listings'
import { isAway, linkOf, troubleOf, type ServerPlace } from '../lib/place'
import { opensHere, stepsAround } from '../lib/shown'
import { CopyRuns } from './copy-runs'
import { FileElsewhere } from './file-elsewhere'
import { GoesInto } from './goes-into'
import { KeepQuestions } from './keep-questions'
import { ProgramFile } from './program-file'
import { ServerEntries } from './server-entries'
import { ServerFileViewer } from './server-file-viewer'

const ASK_AGAIN_MS = 15_000

export interface ServerFolderPageProps {
  projectId: string
  place: ServerPlace
}

/** One folder of the office's server, as it is now. What lies in it stays there until somebody files it into the project. */
export function ServerFolderPage({ projectId, place }: ServerFolderPageProps): JSX.Element {
  const steps = useServerAddress(projectId)
  const { folders } = useLinkedFolders(projectId, place)
  const keeping = useKeep(projectId)
  return (
    <div className="relative flex h-full min-h-0 flex-col" data-testid="server-place">
      <OpenFolder key={steps.folder} projectId={projectId} steps={steps} link={linkOf(steps.folder, folders)} keeping={place.mayKeep ? keeping : null} />
      <KeepQuestions projectId={projectId} asked={keeping} />
    </div>
  )
}

interface OpenPlaceProps {
  projectId: string
  path: string
  count: string | undefined
  onOpen: (path: string) => void
}

function OpenPlace({ projectId, path, count, onOpen }: OpenPlaceProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const nav = useTranslations(navCopy)
  const router = useRouter()
  const root = useSectionPlaceRoot() ?? nav('sections.files')
  const place = useMemo(() => {
    const above = [
      { id: 'files', label: root, onSelect: () => router.push(filesHref(projectId)) },
      ...placesAbove(path).map((one) => ({ id: one, label: lastStep(one), onSelect: () => onOpen(one) })),
    ]
    const trail = (
      <span className="flex min-w-0 items-center gap-1.5">
        {above.map(({ id, label, onSelect }, at) => (
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            {at > 0 && <ChevronRight className="size-3 shrink-0" aria-hidden />}
            <button
              type="button"
              className={cn('hover:text-foreground rounded-inline block truncate', FOCUS_RING)}
              onClick={onSelect}
              onPointerEnter={at > 0 ? () => readAhead(projectId, id) : undefined}
              data-attr="server-folder-leave"
            >
              {label}
            </button>
          </span>
        ))}
      </span>
    )
    const nearest = above[above.length - 1]
    return { title: lastStep(path), trail, levels: above.toReversed(), up: { label: t('place.backTo', { name: nearest.label }), onSelect: nearest.onSelect } }
  }, [t, root, router, projectId, path, onOpen])
  return <ProjectSectionPlace {...place} count={count} />
}

interface Addressed {
  entry: ServerEntry | null
  /** The server was asked, and the file is not there. */
  missing: boolean
}

/** The row of the file in the address, read on its own where the list on screen does not have it. */
function useAddressed(projectId: string, file: string | null, entries: readonly ServerEntry[] | undefined): Addressed {
  const listed = entries?.find(({ path }) => path === file) ?? null
  const [found, setFound] = useState<{ file: string; entry: ServerEntry | null } | null>(null)
  const unlisted = file !== null && entries !== undefined && listed === null
  useEffect(() => {
    if (!unlisted) return
    const asked = new AbortController()
    findServerFile(projectId, file, asked.signal).then((entry) => setFound({ file, entry }), () => undefined)
    return () => asked.abort()
  }, [projectId, file, unlisted])
  const answer = found?.file === file ? found : null
  return { entry: listed ?? answer?.entry ?? null, missing: listed === null && answer !== null && answer.entry === null }
}

interface OpenFolderProps {
  projectId: string
  steps: ServerSteps
  link: LinkedFolder | null
  keeping: Keeping | null
}

function OpenFolder({ projectId, steps, link, keeping }: OpenFolderProps): JSX.Element {
  const { folder: path, file, openFolder, openFile, closeFile } = steps
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [beyond, setBeyond] = useState<readonly ServerEntry[]>([])
  const [fetching, setFetching] = useState(false)
  const phone = usePhoneLayout()
  const router = useRouter()
  const pointed = useSearchParams()
  const [seenFrom, setSeenFrom] = useState(pointed.get(SEEN_FROM_PARAM))
  const leaveFile = (): void => {
    if (seenFrom === null) return closeFile()
    setSeenFrom(null)
    router.replace(documentFilesHref(projectId, seenFrom))
  }
  const reachable = link !== null && !isAway(link)
  const listing = useServerFolder(projectId, path, query, reachable)
  const { data, problem, more, words, searching, stale, reload } = listing
  const trouble = troubleOf(problem)
  const away = link !== null && (!reachable || trouble === 'away')
  const name = lastStep(path)
  const askAgain = reachable && trouble === 'away'
  const resting = away && data !== null && !link.signedOff && link.problem !== 'not_shared'
  const [reading, setReading] = useState<string | null>(null)
  if (!away && reading !== file) setReading(file)
  const addressed = link !== null && (!away || (resting && reading === file)) ? file : null
  const { entry: openedEntry, missing } = useAddressed(projectId, addressed, data?.entries)
  const left = addressed !== null && (missing || trouble === 'gone') ? addressed : null
  const present = left === null ? addressed : null
  const opened = present && opensHere(present) ? present : null
  const forProgram = present && !opensHere(present) ? present : null
  const download = useDownload(projectId)
  useEffect(() => {
    if (!askAgain) return
    const timer = setInterval(() => void reload(), ASK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [askAgain, reload])
  useCopyRunEnd(projectId, () => void reload())
  const search = (next: string): void => {
    setQuery(next)
    setSelected(new Set())
    setBeyond([])
  }
  const loaded = data?.entries ?? []
  const known = new Set(loaded.map((entry) => entry.path))
  const chosen = [...loaded, ...beyond.filter((entry) => !known.has(entry.path))].filter((entry) => selected.has(entry.path))
  const allLoaded = loaded.filter(({ kind }) => kind === 'file').every((entry) => selected.has(entry.path))
  const folders = loaded.filter(({ kind }) => kind === 'folder').length
  const inAll = data && !words && more.has && allLoaded && selected.size < data.total - folders ? data.total - folders : null
  const selectRest = async (): Promise<void> => {
    setFetching(true)
    try {
      const { entries } = await listServerFiles(projectId, { path, limit: KEEP_RUN_MAX })
      const files = entries.filter(({ kind }) => kind === 'file').slice(0, KEEP_RUN_MAX)
      setBeyond(files)
      setSelected(new Set(files.map((entry) => entry.path)))
    } catch {
      toast.error(t('place.selectAllFailed'))
    } finally {
      setFetching(false)
    }
  }
  const keepSelected = async (): Promise<void> => {
    if (await keeping?.keep(chosen)) setSelected(new Set())
  }
  const inFolder = stepsBelowMount(path).join('/')
  const found = words === '' || away || trouble ? undefined : searching ? t('place.searching') : data ? t('place.found', { count: data.total, formatted: count(data.total) }) : undefined

  const body = (): JSX.Element | null => {
    if (away && !resting) return null
    if (link === null) return <EmptyState variant="bare" icon={FolderX} title={t('place.unlinkedTitle')} description={t('place.unlinkedHint')} data-testid="server-folder-unlinked" />
    if (trouble === 'gone') return <EmptyState variant="bare" icon={FolderX} title={t('place.goneTitle')} description={t('place.gone')} data-testid="server-folder-gone" />
    if (!data) return trouble ? <LoadError title={t('place.loadError')} onRetry={reload} /> : <LoadingRows />
    if (data.entries.length === 0 && (data.unopened?.length ?? 0) === 0) {
      return (
        <div role="status" className="text-muted-foreground flex flex-col items-center gap-3 py-16 text-center text-sm" data-testid="server-folder-empty">
          <p className="[overflow-wrap:anywhere]">{words ? t('place.emptySearch', { query: words }) : t('place.emptyFolder')}</p>
          {words && !searching && (
            <Button asChild variant="secondary" size="sm" data-attr="server-search-ask">
              <Link href={askHref(projectId, t('place.askSearchQuestion', { folder: inFolder, query: words }))} data-testid="server-search-ask">
                <MessageSquareText aria-hidden />
                {t('place.askSearch', { productName: PRODUCT_NAME })}
              </Link>
            </Button>
          )}
        </div>
      )
    }
    return (
      <div className={cn('duration-quick transition-opacity ease-out motion-reduce:transition-none', (stale || resting) && 'opacity-50')} inert={resting} aria-busy={searching || undefined}>
        {data.entries.length > 0 && (
          <ServerEntries
            projectId={projectId}
            foundIn={words && !stale ? path : null}
            label={name}
            entries={data.entries}
            keeping={keeping}
            selection={keeping && { paths: selected, change: setSelected }}
            onOpenFolder={openFolder}
            onRestOnFolder={(folder) => readAhead(projectId, folder)}
            onOpenFile={openFile}
            onDownload={download}
          />
        )}
        {data.unopened && data.unopened.length > 0 && (
          <p className="text-muted-foreground mt-3 text-xs [overflow-wrap:anywhere]" data-testid="server-folder-unopened">
            {t('place.unopened', { count: data.unopened.length, name: lastStep(data.unopened[0]) })}
          </p>
        )}
        <LoadMore hasMore={more.has} loading={more.loading} failed={more.failed} onLoadMore={more.load} loadMoreLabel={t('place.more')} loadingLabel={t('place.loadingMore')} failedLabel={t('place.moreError')} />
      </div>
    )
  }

  return (
    <>
      <OpenPlace projectId={projectId} path={path} count={found} onOpen={openFolder} />
      <ProjectSectionActions>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <SearchField size={phone ? 'default' : 'sm'} className={TOOL_ROW_SEARCH_CLASS} value={query} onChange={search} label={t('place.searchIn', { name })} placeholder={t('place.search')} clearLabel={t('place.clearSearch')} />
          {link !== null && !away && trouble === null && !phone && (
            <Button asChild variant="secondary" size="sm" className="ml-auto shrink-0" data-attr="server-folder-ask">
              <Link href={askHref(projectId, t('place.askQuestion', { folder: inFolder }))} data-testid="server-folder-ask">
                <MessageSquareText aria-hidden />
                {t('place.ask', { productName: PRODUCT_NAME })}
              </Link>
            </Button>
          )}
        </div>
      </ProjectSectionActions>
      <Arrival className="shrink-0">
        {away && (
          <div className="px-4 pt-3 md:px-8">
            <Away link={link} />
          </div>
        )}
      </Arrival>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-8 md:px-8" aria-busy={reachable && !data && !trouble}>
        {keeping && <CopyRuns projectId={projectId} />}
        {left && <FileElsewhere key={left} projectId={projectId} path={left} />}
        {body()}
      </div>
      <Arrival>
        {keeping && !away && selected.size > 0 && (
          <div className="bg-sheet shadow-md rounded-overlay mx-4 mb-[max(1rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))] shrink-0 py-2 md:mx-8" data-foot-bar data-testid="server-selection-bar">
            <div className="flex items-center gap-3 px-4">
              <Button type="button" variant="ghost" size="icon" className="-ml-2.5" onClick={() => setSelected(new Set())} aria-label={t('place.clearSelection')} data-attr="server-selection-clear" data-testid="server-selection-clear">
                <X aria-hidden />
              </Button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <p role="status" className="text-sm font-medium whitespace-nowrap tabular-nums">
                    {t('place.selected', { count: selected.size })}
                  </p>
                  {inAll !== null && (
                  <Button type="button" variant="inline" className="touch-target text-meta" loading={fetching} onClick={() => void selectRest()} data-attr="server-select-rest" data-testid="server-select-rest">
                    {t('place.selectAllOf', { formatted: count(inAll) })}
                  </Button>
                  )}
                </div>
                {!(phone && inAll !== null) && <GoesInto projectId={projectId} paths={chosen.map((entry) => entry.path)} disabled={keeping.running.size > 0} onChoose={() => keeping.chooseFor(chosen)} />}
              </div>
              <BusyButton type="button" size="sm" icon={<FolderInput aria-hidden />} busy={keeping.running.size > 0} busyLabel={t('place.keeping')} onClick={() => void keepSelected()} data-attr="server-selection-keep" data-testid="server-selection-keep">
                {t(phone ? 'place.heavy.confirm' : 'place.keep')}
              </BusyButton>
            </div>
          </div>
        )}
      </Arrival>
      <WhileOpen value={forProgram}>
        {(shown, open) => (
          <ProgramFile
            projectId={projectId}
            path={shown}
            open={open}
            entry={openedEntry}
            standing={openedEntry && standingOf(openedEntry, keeping)}
            passage={locusOfAddress(pointed).highlight}
            onDownload={() => download(shown)}
            onClose={leaveFile}
          />
        )}
      </WhileOpen>
      <WhileOpen value={opened}>
        {(shown, open) => (
          <ServerFileViewer
            projectId={projectId}
            path={shown}
            open={open}
            standing={openedEntry && standingOf(openedEntry, keeping)}
            steps={stepsAround(shown, data?.entries ?? [], !more.has, openFile)}
            mark={locusOfAddress(pointed)}
            onDownload={() => download(shown)}
            onClose={leaveFile}
            onFailed={() => {
              closeFile()
              toast.error(t('place.openFailed', { name: lastStep(shown) }))
            }}
          />
        )}
      </WhileOpen>
    </>
  )
}

function Away({ link }: { link: LinkedFolder }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const about = { folder: link.name, name: link.serverName }
  const title = (): string => {
    if (link.problem === 'not_shared') return t('place.notShared', about)
    if (link.problem) return t('place.awayFolder', about)
    return t(link.signedOff ? 'place.signedOff' : 'place.away')
  }
  return (
    <Alert role="status" className="max-w-2xl" data-testid="server-away">
      <TriangleAlert className="text-warning!" aria-hidden />
      <AlertTitle>{title()}</AlertTitle>
      <AlertDescription>
        <p className="text-pretty">
          {link.signedOff ? t('place.signedOffHint') : t(link.problem === 'not_shared' ? 'place.notSharedHint' : 'place.awayHint')}
          {link.awaySince && !link.signedOff && ` ${t('place.awayCall')}`}
        </p>
        {link.awaySince && <p className="tabular-nums">{t('place.awayFacts', { ...about, since: formatMomentNamingToday(link.awaySince, locale) })}</p>}
      </AlertDescription>
    </Alert>
  )
}

function LoadingRows(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div role="status" aria-label={t('place.loading')} className="animate-in fade-in-0 flex flex-col gap-2 fill-mode-backwards pt-1 delay-300 motion-reduce:animate-none">
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <Skeleton key={row} className="h-11 w-full" />
      ))}
    </div>
  )
}

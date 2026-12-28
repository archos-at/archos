'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronRight, FolderInput, FolderX, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { listLinkedFolders, serverFileHref } from '@/adapters/api/file-server-client'
import { Arrival } from '@/components/motion/height-arrival'
import { ProjectSectionActions, ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { LoadError } from '@/components/ui/load-error'
import { LoadMore } from '@/components/ui/load-more'
import { SearchField } from '@/components/ui/search-field'
import { Skeleton } from '@/components/ui/skeleton'
import { TOOL_ROW_SEARCH_CLASS } from '@/features/documents'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { downloadFetched } from '@/lib/browser-download'
import { KEEP_PATHS, SERVER_MOUNT, type LinkedFolder } from '@/lib/file-server/wire'
import { formatMoment } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useKeep, type Keeping } from '../hooks/use-keep'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { useServerAddress, useServerFolder } from '../hooks/use-server-folder'
import { filesHref, lastStep, placesAbove } from '../lib/address'
import { isAway, linkOf, troubleOf, type ServerPlace } from '../lib/place'
import { LinkedFolders } from './linked-folders'
import { ServerEntries } from './server-entries'

const READ_EVERY_MS = 30_000
const TYPING_MS = 300
const ASK_AGAIN_MS = 15_000

export interface ServerFolderPageProps {
  projectId: string
  projectName: string
  place: ServerPlace
  mayKeep: boolean
}

/** One folder of the office's server, as it is now. What lies in it stays there until somebody files it into the project. */
export function ServerFolderPage({ projectId, projectName, place, mayKeep }: ServerFolderPageProps): JSX.Element {
  const { path, open } = useServerAddress(projectId)
  const { data, reload } = useLoaded(`linked:${projectId}`, async (signal) => (await listLinkedFolders(projectId, signal)).folders as readonly LinkedFolder[], {
    initial: place.folders,
    everyMs: READ_EVERY_MS,
  })
  useOfficeEvents(reload)
  const keeping = useKeep(projectId)
  const folders = data ?? place.folders
  return (
    <div className="relative flex h-full min-h-0 flex-col" data-testid="server-place">
      <OpenPlace projectId={projectId} path={path} onOpen={open} />
      {path === SERVER_MOUNT ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-8 md:px-8">
          <LinkedFolders projectId={projectId} projectName={projectName} place={{ ...place, folders }} alone />
        </div>
      ) : (
        <OpenFolder key={path} projectId={projectId} path={path} link={linkOf(path, folders)} keeping={mayKeep ? keeping : null} onOpen={open} />
      )}
    </div>
  )
}

function OpenPlace({ projectId, path, onOpen }: { projectId: string; path: string; onOpen: (path: string) => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const place = useMemo(() => {
    const above = [
      { id: 'files', label: t('place.files'), onSelect: () => router.push(filesHref(projectId)) },
      ...placesAbove(path).map((one) => ({ id: one, label: one === SERVER_MOUNT ? t('place.title') : lastStep(one), onSelect: () => onOpen(one) })),
    ]
    const trail = (
      <span className="flex min-w-0 items-center gap-1.5">
        {above.map(({ id, label, onSelect }, at) => (
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            {at > 0 && <ChevronRight className="size-3 shrink-0" aria-hidden />}
            <button type="button" className={cn('hover:text-foreground rounded-inline block truncate', FOCUS_RING)} onClick={onSelect} data-attr="server-folder-leave">
              {label}
            </button>
          </span>
        ))}
      </span>
    )
    const nearest = above[above.length - 1]
    return { title: path === SERVER_MOUNT ? t('place.title') : lastStep(path), trail, levels: above.toReversed(), up: { label: t('place.backTo', { name: nearest.label }), onSelect: nearest.onSelect } }
  }, [t, router, projectId, path, onOpen])
  return <ProjectSectionPlace {...place} />
}

interface OpenFolderProps {
  projectId: string
  path: string
  link: LinkedFolder | null
  keeping: Keeping | null
  onOpen: (path: string) => void
}

function OpenFolder({ projectId, path, link, keeping, onOpen }: OpenFolderProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const [query, setQuery] = useState('')
  const asked = useDebouncedValue(query, TYPING_MS)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const reachable = link !== null && !isAway(link)
  const listing = useServerFolder(projectId, path, asked, reachable)
  const { data, problem, more } = listing
  const searching = asked.trim() !== ''
  const trouble = troubleOf(problem)
  const away = link !== null && (!reachable || trouble === 'away')
  const name = lastStep(path)
  const askAgain = reachable && trouble === 'away'
  const { reload } = listing
  useEffect(() => {
    if (!askAgain) return
    const timer = setInterval(() => void reload(), ASK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [askAgain, reload])
  const search = (next: string): void => {
    setQuery(next)
    setSelected(new Set())
  }

  const download = async (file: string): Promise<void> => {
    const { saved } = await downloadFetched(serverFileHref(projectId, file), lastStep(file))
    if (!saved) toast.error(t('place.downloadFailed', { name: lastStep(file) }))
  }
  const keepSelected = async (): Promise<void> => {
    await keeping?.keep([...selected])
    setSelected(new Set())
  }

  const body = (): JSX.Element => {
    if (away) return <Away link={link} />
    if (link === null || trouble === 'gone') return <EmptyState variant="bare" icon={FolderX} title={t('place.goneTitle')} description={t('place.gone')} data-testid="server-folder-gone" />
    if (!data) return trouble ? <LoadError title={t('place.loadError')} onRetry={reload} /> : <LoadingRows />
    if (data.entries.length === 0 && (data.unopened?.length ?? 0) === 0) {
      return (
        <p role="status" className="text-muted-foreground py-16 text-center text-sm [overflow-wrap:anywhere]" data-testid="server-folder-empty">
          {searching ? t('place.emptySearch', { query: asked.trim() }) : t('place.emptyFolder')}
        </p>
      )
    }
    return (
      <>
        {searching && (
          <p role="status" className="text-muted-foreground mb-2 text-xs tabular-nums">
            {t('place.found', { count: data.total, formatted: count(data.total) })}
          </p>
        )}
        {data.entries.length > 0 && (
          <ServerEntries
            projectId={projectId}
            foundIn={searching ? path : null}
            label={name}
            entries={data.entries}
            keeping={keeping}
            selected={selected}
            onSelect={setSelected}
            onOpenFolder={onOpen}
            onDownload={(file) => void download(file)}
          />
        )}
        {data.unopened && data.unopened.length > 0 && (
          <p className="text-muted-foreground mt-3 text-xs [overflow-wrap:anywhere]" data-testid="server-folder-unopened">
            {t('place.unopened', { count: data.unopened.length, name: lastStep(data.unopened[0]) })}
          </p>
        )}
        <LoadMore hasMore={more.has} loading={more.loading} failed={more.failed} onLoadMore={more.load} loadMoreLabel={t('place.more')} loadingLabel={t('place.loadingMore')} failedLabel={t('place.moreError')} />
      </>
    )
  }

  return (
    <>
      <ProjectSectionActions>
        <SearchField className={TOOL_ROW_SEARCH_CLASS} value={query} onChange={search} label={t('place.searchIn', { name })} placeholder={t('place.search')} clearLabel={t('place.clearSearch')} />
      </ProjectSectionActions>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-8 md:px-8" aria-busy={!data && !trouble && !away}>
        {body()}
      </div>
      <Arrival>
        {keeping && selected.size > 0 && (
          <div className="bg-sheet shadow-md rounded-overlay mx-4 mb-[max(1rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))] shrink-0 py-2 md:mx-8" data-testid="server-selection-bar">
            <div className="flex items-center gap-3 px-4">
              <Button type="button" variant="ghost" size="icon" className="-ml-2.5" onClick={() => setSelected(new Set())} aria-label={t('place.clearSelection')} data-attr="server-selection-clear" data-testid="server-selection-clear">
                <X aria-hidden />
              </Button>
              <div className="min-w-0 flex-1">
                <p role="status" className="text-sm font-medium whitespace-nowrap tabular-nums">
                  {t('place.selected', { count: selected.size })}
                </p>
                {selected.size >= KEEP_PATHS && <p className="text-meta text-muted-foreground">{t('place.selectionMost', { count: KEEP_PATHS })}</p>}
              </div>
              <BusyButton type="button" size="sm" icon={<FolderInput aria-hidden />} busy={keeping.running.size > 0} busyLabel={t('place.keeping')} onClick={() => void keepSelected()} data-attr="server-selection-keep" data-testid="server-selection-keep">
                {t('place.keep')}
              </BusyButton>
            </div>
          </div>
        )}
      </Arrival>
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
    return link.awaySince ? t('place.away', { ...about, since: formatMoment(link.awaySince, locale) }) : t('place.awayNow', about)
  }
  return (
    <Alert role="status" data-testid="server-away">
      <TriangleAlert className="text-warning!" aria-hidden />
      <AlertTitle>{title()}</AlertTitle>
      <AlertDescription>
        <p>{t(link.problem === 'not_shared' ? 'place.notSharedHint' : 'place.awayHint')}</p>
      </AlertDescription>
    </Alert>
  )
}

function LoadingRows(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div role="status" aria-label={t('place.loading')} className="flex flex-col gap-2 pt-1">
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <Skeleton key={row} className="h-11 w-full" />
      ))}
    </div>
  )
}

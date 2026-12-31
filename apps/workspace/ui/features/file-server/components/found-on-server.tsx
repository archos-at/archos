'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LoadMore } from '@/components/ui/load-more'
import { SectionLabel } from '@/components/ui/section-label'
import { WhileOpen } from '@/components/ui/while-open'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { PRODUCT_NAME } from '@/lib/brand'
import { SERVER_MOUNT, type LinkedFolder } from '@/lib/file-server/wire'
import { cn } from '@/lib/utils'
import { askHref } from '@/shared/navigation/ask-href'
import { useDownload } from '../hooks/use-download'
import { useKeep } from '../hooks/use-keep'
import { useServerFolder } from '../hooks/use-server-folder'
import { folderOf, lastStep } from '../lib/address'
import { standingOf } from '../lib/keeping'
import { isAway, troubleOf } from '../lib/place'
import { stepsAround } from '../lib/shown'
import { KeepQuestions } from './keep-questions'
import { ServerEntries } from './server-entries'
import { ServerFileViewer } from './server-file-viewer'

const TYPING_MS = 300
const FIRST_ROWS = 5

export interface FoundOnServerProps {
  projectId: string
  words: string
  folders: readonly LinkedFolder[]
  mayKeep: boolean
}

/** What the linked folders have under these names, below what the project has itself. */
export function FoundOnServer({ words, folders, ...rest }: FoundOnServerProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [rested, setRested] = useState(false)
  useEffect(() => {
    if (rested) return
    const timer = setTimeout(() => setRested(true), TYPING_MS)
    return () => clearTimeout(timer)
  }, [rested, words])
  const away = folders.every(isAway)
  return (
    <section aria-label={t('place.heading')} data-testid="found-on-server">
      {away ? (
        <Headed>
          <Line>{t('elsewhere.away')}</Line>
        </Headed>
      ) : rested ? (
        <Hits words={words} below={folders.length === 1 ? folders[0].path : folderOf(SERVER_MOUNT)} {...rest} />
      ) : (
        <Headed count={t('place.searching')} />
      )}
    </section>
  )
}

function Headed({ count, quiet = false, children }: { count?: string; quiet?: boolean; children?: ReactNode }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      <div className="mb-1 flex min-h-8 items-center gap-2">
        <SectionLabel as="h2" className="px-0">
          {t('place.heading')}
        </SectionLabel>
        {count && (
          <span role="status" className={quiet ? 'sr-only' : 'text-muted-foreground text-xs tabular-nums'}>
            {count}
          </span>
        )}
      </div>
      {children}
    </>
  )
}

const Line = ({ children }: { children: ReactNode }): JSX.Element => <p className="text-muted-foreground text-sm [overflow-wrap:anywhere]">{children}</p>

interface HitsProps extends Omit<FoundOnServerProps, 'folders'> {
  /** Where the way to each file begins. */
  below: string
}

function Hits({ projectId, words, below, mayKeep }: HitsProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const { data, problem, more, searching, stale } = useServerFolder(projectId, SERVER_MOUNT, words, true)
  const keeping = useKeep(projectId)
  const download = useDownload(projectId)
  const [all, setAll] = useState(false)
  const [opened, setOpened] = useState<string | null>(null)
  const trouble = troubleOf(problem)
  if (trouble && !data) {
    return (
      <Headed>
        <Line>{t(trouble === 'away' ? 'elsewhere.away' : 'elsewhere.failed')}</Line>
      </Headed>
    )
  }
  if (!data) return <Headed count={t('place.searching')} />
  const ask = (
    <Button asChild variant="inline" className="touch-target" data-attr="server-search-ask">
      <Link href={askHref(projectId, t('elsewhere.question', { query: words }))} data-testid="server-search-ask">
        {t('place.askSearch', { productName: PRODUCT_NAME })}
      </Link>
    </Button>
  )
  if (data.entries.length === 0) {
    return (
      <Headed count={searching ? t('place.searching') : undefined}>
        {!searching && (
          <Line>
            {t('elsewhere.nothing')} {ask}
          </Line>
        )}
      </Headed>
    )
  }
  const shown = all ? data.entries : data.entries.slice(0, FIRST_ROWS)
  const openedEntry = data.entries.find(({ path }) => path === opened)
  return (
    <Headed count={searching ? t('place.searching') : t('elsewhere.found', { count: data.total, formatted: count(data.total) })} quiet={!searching}>
      <div className={cn('duration-quick transition-opacity ease-out motion-reduce:transition-none', stale && 'opacity-50')} aria-busy={searching || undefined}>
        <ServerEntries
          projectId={projectId}
          foundIn={below}
          label={t('place.heading')}
          entries={shown}
          keeping={mayKeep ? keeping : null}
          selection={null}
          onOpenFile={setOpened}
          onDownload={download}
        />
      </div>
      {!all && !searching && data.total > shown.length && (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground mt-1 -ml-3.5" onClick={() => setAll(true)} data-attr="server-found-all" data-testid="server-found-all">
          {t('elsewhere.all', { formatted: count(data.total) })}
        </Button>
      )}
      {all && <LoadMore hasMore={more.has} loading={more.loading} failed={more.failed} onLoadMore={more.load} loadMoreLabel={t('place.more')} loadingLabel={t('place.loadingMore')} failedLabel={t('place.moreError')} />}
      {!searching && (
        <p className="mt-2 text-sm">{ask}</p>
      )}
      <KeepQuestions projectId={projectId} asked={keeping} />
      <WhileOpen value={opened}>
        {(path, open) => (
          <ServerFileViewer
            projectId={projectId}
            path={path}
            open={open}
            standing={openedEntry ? standingOf(openedEntry, mayKeep ? keeping : null) : null}
            steps={stepsAround(path, shown, true, setOpened)}
            onDownload={() => download(path)}
            onClose={() => setOpened(null)}
            onFailed={() => {
              setOpened(null)
              toast.error(t('place.openFailed', { name: lastStep(path) }))
            }}
          />
        )}
      </WhileOpen>
    </Headed>
  )
}

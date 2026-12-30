'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { FileText, ServerOff } from 'lucide-react'
import { searchOfficeServer } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { MatchedSegments, MetaLine, MetaPart, ResultRow, ResultSection, SearchNote } from '@/features/search'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { PRODUCT_NAME } from '@/lib/brand'
import type { OfficeServerAnswer, OfficeServerHit, UnsearchedProject } from '@/lib/file-server/wire'
import { formatRelativeTime } from '@/lib/format'
import { termSegments } from '@/lib/text/term-segments'
import { serverHref } from '@/shared/navigation/server-href'
import { useLoaded } from '../hooks/use-loaded'
import { lastStep, stepsBelowMount } from '../lib/address'

const FIRST_ROWS = 5
const NAMED = 3

export interface FoundInOfficeProps {
  words: string
  /** Null for every project the person may open. */
  projectId: string | null
}

/** Files on the office’s server by name, over the projects of this person. Says so where one of them could not be asked. */
export function FoundInOffice({ words, projectId }: FoundInOfficeProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { data, problem, reload } = useLoaded(words, (signal) => searchOfficeServer({ text: words, ...(projectId ? { projectIds: [projectId] } : {}) }, signal))
  if (problem && !data) {
    return (
      <Headed>
        <Line>
          {t('elsewhere.failed')}{' '}
          <Button type="button" variant="inline" className="touch-target" onClick={() => void reload()} data-attr="server-office-search-retry">
            {t('elsewhere.again')}
          </Button>
        </Line>
      </Headed>
    )
  }
  if (!data) return <Headed count={t('place.searching')} />
  if (data.projects === 0) return null
  if (data.hits.length > 0) return <Hits key={words} words={words} answer={data} />
  const reached = data.unsearched.length < data.projects
  return (
    <Headed>
      {reached && <Line>{t('elsewhere.nothingNamed', { query: words, productName: PRODUCT_NAME })}</Line>}
      <Unsearched projects={data.unsearched} />
    </Headed>
  )
}

function Headed({ count, children }: { count?: string; children?: ReactNode }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <section aria-label={t('place.heading')} className="flex min-w-0 flex-col gap-1.5" data-testid="found-in-office">
      <header className="flex items-baseline gap-2">
        <SectionLabel as="h2">{t('place.heading')}</SectionLabel>
        {count && (
          <span role="status" className="text-muted-foreground text-xs">
            {count}
          </span>
        )}
      </header>
      {children}
    </section>
  )
}

const Line = ({ children }: { children: ReactNode }): JSX.Element => <p className="text-muted-foreground max-w-prose text-sm text-pretty [overflow-wrap:anywhere]">{children}</p>

function Hits({ words, answer: { hits, total, unsearched } }: { words: string; answer: OfficeServerAnswer }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const [all, setAll] = useState(false)
  const shown = all ? hits : hits.slice(0, FIRST_ROWS)
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="found-in-office">
      <ResultSection title={t('place.heading')} count={t('elsewhere.found', { count: total, formatted: count(total) })}>
        {shown.map((hit) => (
          <Hit key={`${hit.projectId}:${hit.path}`} hit={hit} words={words} />
        ))}
      </ResultSection>
      {shown.length < hits.length && (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-1 self-start" onClick={() => setAll(true)} data-attr="server-office-search-all" data-testid="found-in-office-all">
          {t(hits.length < total ? 'elsewhere.someMore' : 'elsewhere.all', { formatted: count(hits.length) })}
        </Button>
      )}
      {all && hits.length < total && <Line>{t('elsewhere.newest', { shown: count(hits.length) })}</Line>}
      <Unsearched projects={unsearched} />
    </div>
  )
}

function Hit({ hit: { projectId, projectName, path, modified, in_project }, words }: { hit: OfficeServerHit; words: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const way = stepsBelowMount(path).slice(1, -1).join(' / ')
  return (
    <ResultRow
      href={serverHref(projectId, path)}
      icon={FileText}
      title={<MatchedSegments segments={termSegments(lastStep(path), words)} testId="found-in-office-match" keepUnits={false} />}
      meta={
        <MetaLine
          parts={[
            <span key="project" className="truncate">{projectName}</span>,
            way && <span key="way" className="truncate">{way}</span>,
            modified && <MetaPart key="modified">{formatRelativeTime(modified, locale)}</MetaPart>,
            in_project && <MetaPart key="copy">{t('place.inProject')}</MetaPart>,
          ]}
        />
      }
      testId="found-in-office-hit"
    />
  )
}

function Unsearched({ projects }: { projects: readonly UnsearchedProject[] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      {(['away', 'late'] as const).map((because) => {
        const names = projects.filter((one) => one.because === because).map(({ projectName }) => projectName)
        if (names.length === 0) return null
        const some = names.slice(0, NAMED).join(', ')
        const left = names.length - NAMED
        return (
          <SearchNote key={because} icon={ServerOff} testId={`found-in-office-${because}`}>
            {t(`elsewhere.unsearched.${because}`, { projects: left > 0 ? t('elsewhere.unsearched.more', { names: some, count: left }) : some })}
          </SearchNote>
        )
      })}
    </>
  )
}

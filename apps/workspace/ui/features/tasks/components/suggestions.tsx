'use client'

import type { JSX } from 'react'
import { Badge } from '@/components/ui/badge'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { cn } from '@/lib/utils'
import { SUGGESTIONS, type Suggestion } from '../lib/suggestions'

const TONE = { open: 'bg-warning', late: 'bg-danger', done: 'bg-success', calm: 'bg-muted-foreground' } as const

const SECTION = 'listing-container @container/suggestions flex flex-col gap-3 px-4 pt-8 md:px-8'
const COLUMNS = 'grid gap-3 @xl/suggestions:grid-cols-2 @3xl/suggestions:grid-cols-3'
const CARD = 'bg-sheet flex min-w-0 flex-col overflow-hidden rounded-lg shadow-sm'

export function SuggestionsSkeleton(): JSX.Element {
  return (
    <div className={SECTION} aria-hidden="true" data-testid="task-suggestions-loading">
      <Skeleton className="h-4 w-24" />
      <div className={COLUMNS}>
        {SUGGESTIONS.map((suggestion) => (
          <div key={suggestion.key} className={CARD}>
            <div className="bg-desk border-hairline border-b px-4 pt-3">
              <Skeleton className="h-22 rounded-b-none" />
            </div>
            <div className="flex flex-col gap-1 p-4">
              <Skeleton className="h-5 w-3/5" />
              <div className="flex flex-col gap-2 py-0.5">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** What the result will look like: a drawn example, never a real file. */
function ExampleResult({ suggestion }: { suggestion: Suggestion }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <span className="bg-desk border-hairline block w-full border-b px-4 pt-3" aria-hidden>
      <span className="bg-sheet border-edge text-meta flex h-22 flex-col gap-1 overflow-hidden rounded-t-md border border-b-0 px-3 pt-2">
        <span className="text-muted-foreground shrink-0 truncate">{t(`suggestions.${suggestion.key}.file`)}</span>
        {suggestion.lines.map((tone, index) => (
          <span key={index} className="flex shrink-0 items-center gap-2">
            <span className={cn('size-1.5 shrink-0 rounded-full', TONE[tone])} />
            <span className="truncate">{t(`suggestions.${suggestion.key}.line${index + 1}`)}</span>
          </span>
        ))}
      </span>
    </span>
  )
}

export function Suggestions({ onPick }: { onPick: (message: string) => void }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <section className={cn('arrives', SECTION)} aria-label={t('suggestions.title')} data-testid="task-suggestions">
      <SectionLabel as="h2">{t('suggestions.title')}</SectionLabel>
      <div className={COLUMNS}>
        {SUGGESTIONS.map((suggestion) => {
          const name = t(`suggestions.${suggestion.key}.name`)
          const about = t(`suggestions.${suggestion.key}.about`)
          return (
            <button
              key={suggestion.key}
              type="button"
              onClick={() =>
                onPick(suggestion.template ? t('start.fromTemplate', { name }) : t('start.fromSuggestion', { name, about }))
              }
              className={cn(CARD, 'hover:bg-sheet-hover text-left transition-colors duration-snap ease-out motion-reduce:transition-none')}
              data-testid="task-suggestion"
            >
              <ExampleResult suggestion={suggestion} />
              <span className="flex flex-col gap-1 p-4">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-name">{name}</span>
                  {suggestion.template && <Badge variant="secondary">{t('suggestions.template')}</Badge>}
                </span>
                <span className="text-muted-foreground text-sm leading-snug">{about}</span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

'use client'

import { useMemo, useState, type JSX } from 'react'
import Link from 'next/link'
import { SearchField } from '@/components/ui/search-field'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { helpCopy } from '@/i18n/namespaces/help'
import type { HelpLink, UseCaseHelp } from '@/lib/features/help'
import { findHelp, type HelpEntry } from '@/lib/features/help-search'
import { HelpLinks } from './help-links'

const LINK = 'underline-offset-4 hover:underline'

interface HelpIndexProps {
  useCases: readonly UseCaseHelp[]
  others: readonly HelpLink[]
  pages: readonly HelpEntry[]
}

export function HelpIndex({ useCases, others, pages }: HelpIndexProps): JSX.Element {
  const t = useTranslations(helpCopy)
  const [query, setQuery] = useState('')
  const found = useMemo(() => findHelp(pages, query), [pages, query])
  const searching = query.trim() !== ''

  return (
    <>
      <div className="mb-6">
        <SearchField
          className="max-w-xl"
          value={query}
          onChange={setQuery}
          label={t('search')}
          placeholder={t('search')}
          clearLabel={t('clearSearch')}
        />
      </div>
      <p className="sr-only" role="status">
        {searching && found.length > 0 ? t('found', { count: found.length }) : ''}
      </p>
      {searching ? (
        found.length > 0 ? (
          <HelpLinks links={found} label={t('search')} />
        ) : (
          <p className="text-muted-foreground" role="status">
            {t('nothingFound', { query: query.trim() })}
          </p>
        )
      ) : (
        <div className="grid gap-4 @2xl/section:grid-cols-2">
          {useCases.map(({ page, href, title, summary, features }) => (
            <section key={page} className="rounded-surface bg-card border p-5" data-testid="help-use-case">
              <h2 className="text-section font-medium">
                <Link href={href} className={LINK} data-attr="help-use-case-open">
                  {title}
                </Link>
              </h2>
              <p className="text-muted-foreground mt-1 mb-4 text-sm text-pretty">{summary}</p>
              <FeatureNames features={features} />
            </section>
          ))}
          {others.length > 0 && (
            <section className="rounded-surface border p-5">
              <h2 className="text-section mb-4 font-medium">{t('other')}</h2>
              <FeatureNames features={others} />
            </section>
          )}
        </div>
      )}
    </>
  )
}

function FeatureNames({ features }: { features: readonly HelpLink[] }): JSX.Element {
  return (
    <ul className="grid gap-x-4 gap-y-1.5 pointer-coarse:gap-y-0 text-sm @md/section:grid-cols-2">
      {features.map(({ href, title }) => (
        <li key={href} className="min-w-0">
          <Link href={href} className={cn(LINK, 'pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center')} data-attr="help-page-open">
            {title}
          </Link>
        </li>
      ))}
    </ul>
  )
}

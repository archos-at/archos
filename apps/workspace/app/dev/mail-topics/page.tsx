'use client'

import type { JSX } from 'react'
import { use } from 'react'
import { I18nProvider } from '@/i18n'
import { TopicPage } from '@/features/mail-topics/components/topic-page'
import { TopicsOverview } from '@/features/mail-topics/components/topics-overview'
import { DevVariantStrip, HiddenDevChrome } from '../inbound-mail/dev-chrome'
import { PROJECT_ID, TOPICS, TOPIC_PAGE, fixtureOverviewClient, fixtureTopicPageClient } from './fixtures'

type SearchParams = Record<string, string | string[] | undefined>

const VARIANTS = ['topic', 'topic-reader', 'overview', 'overview-empty'] as const

export default function MailTopicsDevPage({ searchParams }: { searchParams: Promise<SearchParams> }): JSX.Element {
  const params = use(searchParams)
  const requested = typeof params.variant === 'string' ? params.variant : ''
  const variant = (VARIANTS as readonly string[]).includes(requested) ? requested : 'topic'
  const locale = params.locale === 'en' ? 'en' : 'de'
  return (
    <I18nProvider initialLocale={locale} fixedLocale>
      <main className="bg-background min-h-dvh pb-16" data-testid="mail-topics-preview">
        {variant === 'topic' && <TopicPage projectId={PROJECT_ID} initial={TOPIC_PAGE} client={fixtureTopicPageClient} />}
        {variant === 'topic-reader' && <TopicPage projectId={PROJECT_ID} initial={{ ...TOPIC_PAGE, canEdit: false }} client={fixtureTopicPageClient} />}
        {variant === 'overview' && <TopicsOverview projectId={PROJECT_ID} initial={TOPICS} client={fixtureOverviewClient} />}
        {variant === 'overview-empty' && <TopicsOverview projectId={PROJECT_ID} initial={{ topics: [], canEdit: true }} client={fixtureOverviewClient} />}
        {params.chrome !== '0' ? <DevVariantStrip base="/dev/mail-topics" variants={VARIANTS} current={variant} locale={locale} /> : <HiddenDevChrome />}
      </main>
    </I18nProvider>
  )
}

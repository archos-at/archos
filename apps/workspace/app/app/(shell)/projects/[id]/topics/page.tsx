import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { getTranslations } from '@/i18n/server'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import { getProjectTopics } from '@/lib/project-topics/service'
import { TopicsOverview } from '@/features/mail-topics/components/topics-overview'

interface TopicsPageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(mailTopicsCopy)
  return { title: t('title') }
}

export default async function TopicsPage({ params }: TopicsPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    const initial = await getProjectTopics(session, id).catch(() => null)
    if (!initial) notFound()
    return <TopicsOverview projectId={id} initial={initial} />
  })
}

import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { getTranslations } from '@/i18n/server'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import { getProjectTopic } from '@/lib/project-topics/service'
import { TopicPage } from '@/features/mail-topics/components/topic-page'

interface TopicPageRouteProps {
  params: Promise<{ id: string; topicId: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(mailTopicsCopy)
  return { title: t('title') }
}

export default async function TopicPageRoute({ params }: TopicPageRouteProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id, topicId } = await params
    const initial = await getProjectTopic(session, id, topicId).catch(() => null)
    if (!initial) notFound()
    return <TopicPage key={topicId} projectId={id} initial={initial} />
  })
}

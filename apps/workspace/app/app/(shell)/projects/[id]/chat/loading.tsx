import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { getTranslations } from '@/i18n/server'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { ChatSkeleton } from '../section-loading'

export default async function ProjectChatLoading(): Promise<JSX.Element> {
  const t = await getTranslations(projectsCopy)
  return (
    <ChatSkeleton>
      <PageLoadingStatus>{t('section.loading')}</PageLoadingStatus>
    </ChatSkeleton>
  )
}

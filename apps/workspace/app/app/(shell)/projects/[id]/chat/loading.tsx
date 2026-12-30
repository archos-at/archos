'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { ChatSkeleton } from '../section-loading'

export default function ProjectChatLoading(): JSX.Element {
  const t = useTranslations(projectsCopy)
  return (
    <ChatSkeleton>
      <PageLoadingStatus>{t('section.loading')}</PageLoadingStatus>
    </ChatSkeleton>
  )
}

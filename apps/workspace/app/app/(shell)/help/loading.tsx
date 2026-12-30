'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { HelpSkeleton } from '@/features/help'
import { useTranslations } from '@/i18n'
import { helpCopy } from '@/i18n/namespaces/help'

export default function HelpLoading(): JSX.Element {
  const t = useTranslations(helpCopy)
  return (
    <HelpSkeleton>
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
    </HelpSkeleton>
  )
}

'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { SectionLoading } from './section-loading'

export default function OrganizationLoading(): JSX.Element {
  const t = useTranslations(organizationCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <SectionLoading />
    </div>
  )
}

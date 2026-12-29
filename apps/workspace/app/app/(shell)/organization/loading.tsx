import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { SectionLoading } from './section-loading'

export default async function OrganizationLoading(): Promise<JSX.Element> {
  const t = await getTranslations(organizationCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <SectionLoading />
    </div>
  )
}

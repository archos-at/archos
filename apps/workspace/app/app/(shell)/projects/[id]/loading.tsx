import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { getTranslations } from '@/i18n/server'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { SectionLoading } from './section-loading'

export default async function ProjectSectionLoading(): Promise<JSX.Element> {
  const t = await getTranslations(projectsCopy)
  return (
    <>
      <PageLoadingStatus>{t('section.loading')}</PageLoadingStatus>
      <SectionLoading />
    </>
  )
}

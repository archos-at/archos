'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { SectionLoading } from './section-loading'

export default function ProjectSectionLoading(): JSX.Element {
  const t = useTranslations(projectsCopy)
  return (
    <>
      <PageLoadingStatus>{t('section.loading')}</PageLoadingStatus>
      <SectionLoading />
    </>
  )
}

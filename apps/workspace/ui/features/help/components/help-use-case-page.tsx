'use client'

import type { JSX } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { helpCopy } from '@/i18n/namespaces/help'
import type { UseCaseHelp } from '@/lib/features/help'
import { HelpLinks } from './help-links'
import { HelpSection, Moments } from './help-section'

export function HelpUseCasePage({ page }: { page: UseCaseHelp }): JSX.Element {
  const t = useTranslations(helpCopy)
  return (
    <article className="[&>*]:max-w-2xl">
      <PageHeader title={page.title} subtitle={page.summary} subtitleOnPhone titleOnPhone />
      <HelpSection heading={t('whenHeading')}>
        <Moments when={page.when} />
      </HelpSection>
      <HelpSection heading={t('featuresHeading')}>
        <HelpLinks links={page.features} label={t('featuresHeading')} />
      </HelpSection>
    </article>
  )
}

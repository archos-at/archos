import type { JSX } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import type { UseCaseHelp } from '@/lib/features/help'
import { HelpLinks } from './help-links'
import { HelpSection, Moments } from './help-section'

export async function HelpUseCasePage({ page }: { page: UseCaseHelp }): Promise<JSX.Element> {
  const t = await getTranslations(helpCopy)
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

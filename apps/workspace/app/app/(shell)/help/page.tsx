import type { JSX } from 'react'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { HelpIndex } from '@/features/help'
import { getLocale, getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import { withPageSession } from '@/lib/auth/require-auth'
import { holderAnywhere } from '@/lib/features/held'
import { helpEntries, otherFeaturesHelp, helpByUseCase } from '@/lib/features/help'

export default async function HelpPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const reader = await holderAnywhere(session)
    const t = await getTranslations(helpCopy)
    const locale = await getLocale()
    return (
      <ShellContent data-titled-above="">
        <BackLink fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-6" title={t('title')} subtitle={t('subtitle')} />
        <HelpIndex useCases={helpByUseCase(reader, locale)} others={otherFeaturesHelp(reader, locale)} pages={helpEntries(reader, locale)} />
      </ShellContent>
    )
  })
}

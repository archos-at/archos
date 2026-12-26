import type { JSX } from 'react'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { HelpIndex } from '@/features/help'
import { getLocale, getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import { withPageSession } from '@/lib/auth/require-auth'
import { helpEntries, otherFeaturesHelp, useCasesHelp } from '@/lib/features/help'

export default async function HelpPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(helpCopy)
    const locale = await getLocale()
    return (
      <ShellContent data-titled-above="">
        <BackLink fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-6" title={t('title')} subtitle={t('subtitle')} />
        <HelpIndex useCases={useCasesHelp(session, locale)} others={otherFeaturesHelp(session, locale)} pages={helpEntries(session, locale)} />
      </ShellContent>
    )
  })
}

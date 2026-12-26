import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { BackLink, ShellContent } from '@/components/shell'
import { HelpUseCasePage } from '@/features/help'
import { getLocale, getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import { withPageSession } from '@/lib/auth/require-auth'
import { helpByUseCase } from '@/lib/features/help'
import { HELP_PATH } from '@/lib/features/help-paths'
import { holderAnywhere } from '@/lib/features/held'

export default async function HelpUseCase({ params }: { params: Promise<{ useCase: string }> }): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const reader = await holderAnywhere(session)
    const { useCase } = await params
    const page = helpByUseCase(reader, await getLocale()).find(each => each.page === useCase)
    if (!page) notFound()
    const t = await getTranslations(helpCopy)
    return (
      <ShellContent>
        <BackLink fallbackHref={HELP_PATH} fallbackLabel={t('backToHelp')} />
        <HelpUseCasePage page={page} />
      </ShellContent>
    )
  })
}

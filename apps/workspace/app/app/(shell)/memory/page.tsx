import type { JSX } from 'react'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { PersonalMemoryPanel } from '@/features/personal-memory'
import { getTranslations } from '@/i18n/server'
import { personalMemoryCopy } from '@/i18n/namespaces/personal-memory'
import { withPageSession } from '@/lib/auth/require-auth'

export default async function PersonalMemoryPage(): Promise<JSX.Element> {
  return withPageSession(async () => {
    const t = await getTranslations(personalMemoryCopy)
    return (
      <ShellContent data-titled-above="" className="pb-16 md:pb-10">
        <BackLink className="touch-target mb-6" fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-8" title={t('title')} subtitle={t('subtitle')} subtitleOnPhone />
        <PersonalMemoryPanel />
      </ShellContent>
    )
  })
}

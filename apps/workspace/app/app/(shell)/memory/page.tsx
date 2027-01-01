import type { JSX } from 'react'
import { type Metadata } from 'next'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { PersonalMemoryPanel } from '@/features/personal-memory'
import { getTranslations } from '@/i18n/server'
import { personalMemoryCopy } from '@/i18n/namespaces/personal-memory'
import { withPageSession } from '@/lib/auth/require-auth'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(personalMemoryCopy)
  return { title: t('title') }
}

export default async function PersonalMemoryPage(): Promise<JSX.Element> {
  return withPageSession(async () => {
    const t = await getTranslations(personalMemoryCopy)
    return (
      <ShellContent data-titled-above="">
        <BackLink fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-6" title={t('title')} subtitle={t('subtitle')} subtitleOnPhone />
        <PersonalMemoryPanel />
      </ShellContent>
    )
  })
}

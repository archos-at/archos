import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { SkillsPanel } from '@/features/skills/components/skills-panel'
import { getTranslations } from '@/i18n/server'
import { skillsCopy } from '@/i18n/namespaces/skills'
import { canManageSkills } from '@/lib/authz/organizations'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { withPageSession } from '@/lib/auth/require-auth'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(skillsCopy)
  return { title: t('title') }
}

export default async function SkillsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isSkillsEnabled(session)) notFound()
    const t = await getTranslations(skillsCopy)
    return (
      <ShellContent className="pb-16 md:pb-10">
        <BackLink className="touch-target mb-6" fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-8" title={t('title')} subtitle={t('subtitle')} subtitleOnPhone />
        <SkillsPanel canManageOrgSkills={canManageSkills(session)} />
      </ShellContent>
    )
  })
}

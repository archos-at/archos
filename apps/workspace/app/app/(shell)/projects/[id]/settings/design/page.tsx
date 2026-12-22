import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { resolveProjectSettingsAccess } from '@/lib/projects/settings-access'
import { PageHeader } from '@/components/ui/page-header'
import { DesignSystemEditor } from '@/features/design-systems'
import { getTranslations } from '@/i18n/server'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(designSystemsCopy)
  return { title: t('title') }
}

export default async function ProjectDesignSettingsPage({ params }: PageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const access = await resolveProjectSettingsAccess(session, id)
    const t = await getTranslations(designSystemsCopy)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('title')} subtitle={t('subtitle.project')} />
        <DesignSystemEditor projectId={id} canManage={access.manage} designsInChat={isSkillsEnabled(session)} />
      </div>
    )
  })
}

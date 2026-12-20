import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { can } from '@/lib/authz/decide'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { SkillsSection } from '@/features/skills/components/skills-section'
import { getTranslations } from '@/i18n/server'
import { settingsCopy } from '@/i18n/namespaces/settings'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(settingsCopy)
  return { title: t('project.nav.skills') }
}

export default async function ProjectSkillsSettingsPage({ params }: PageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isSkillsEnabled(session)) notFound()
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const canWrite = await can(session, 'project:skills:manage', { type: 'project', id })
    return <SkillsSection holder="project" projectId={id} canWrite={canWrite} />
  })
}

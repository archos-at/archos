import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { can } from '@/lib/authz/decide'
import { canManageSkills } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { SkillsPanel } from '@/features/skills/components/skills-panel'

interface ProjectSkillsPageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(navCopy)
  return { title: t('sections.skills') }
}

export default async function ProjectSkillsPage({ params }: ProjectSkillsPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isSkillsEnabled(session)) notFound()
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const canManageProjectSkills = await can(session, 'project:skills:manage', { type: 'project', id })
    return (
      <SkillsPanel
        projectId={id}
        canManageOrgSkills={canManageSkills(session)}
        canManageProjectSkills={canManageProjectSkills}
      />
    )
  })
}

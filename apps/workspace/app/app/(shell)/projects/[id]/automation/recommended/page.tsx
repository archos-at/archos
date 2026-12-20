import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isAutomationEnabled, isSkillsEnabled } from '@/lib/authz/feature-flags'
import { findProjectInOrg } from '@/lib/projects/repository'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { RecommendedPanel } from '@/features/automation/components/recommended-panel'

interface RecommendedPageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(navCopy)
  return { title: t('sections.automation') }
}

export default async function RecommendedPage({ params }: RecommendedPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isSkillsEnabled(session) || !isAutomationEnabled(session)) notFound()
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const project = await findProjectInOrg(id, session.organizationId)
    if (!project) notFound()

    let canManageJobs = false
    try {
      await requireProjectAccess(session, id, 'project:skills:manage')
      canManageJobs = true
    } catch {
      // Read-only: the templates show, without „Einrichten“.
    }

    return (
      <div className="flex h-full min-h-0 flex-col">
        <RecommendedPanel projectId={id} canManageJobs={canManageJobs} />
      </div>
    )
  })
}

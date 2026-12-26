import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { can } from '@/lib/authz/decide'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isAutomationEnabled, isSkillsEnabled } from '@/lib/authz/feature-flags'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { automationHrefs } from '@/features/tasks/lib/automation-hrefs'
import { skillsHrefFor } from '@/features/automation/lib/skills-moved'
import { TasksPanel } from '@/features/tasks/components/tasks-panel'

interface AutomationPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; skill?: string; template?: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(navCopy)
  return { title: t('sections.automation') }
}

export default async function AutomationPage({
  params,
  searchParams,
}: AutomationPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isSkillsEnabled(session)) {
      notFound()
    }
    const { id } = await params
    const { tab, skill, template } = await searchParams
    await requireProjectAccess(session, id, 'project:view')
    const movedTo = skillsHrefFor(id, { tab, skill })
    if (movedTo) redirect(movedTo)
    if (!isAutomationEnabled(session)) {
      notFound()
    }

    if (template) redirect(automationHrefs(id).setUp(template))

    const project = { type: 'project', id } as const
    const [canManageJobs, canEdit] = await Promise.all([can(session, 'project:skills:manage', project), can(session, 'project:edit', project)])

    return (
      <TasksPanel
        projectId={id}
        canManageJobs={canManageJobs}
        canEdit={canEdit}
      />
    )
  })
}

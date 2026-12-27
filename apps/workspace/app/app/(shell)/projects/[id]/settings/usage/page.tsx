import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getProjectUsage } from '@/lib/budgets/service'
import { getProjectActivity } from '@/lib/projects/activity'
import { resolveProjectSettingsAccess } from '@/lib/projects/settings-access'
import { UsageSettings } from '@/features/projects/components/settings/usage-settings'
import { getTranslations } from '@/i18n/server'
import { settingsCopy } from '@/i18n/namespaces/settings'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(settingsCopy)
  return { title: t('project.nav.usage') }
}

export default async function ProjectUsageSettingsPage({
  params,
}: PageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')

    const access = await resolveProjectSettingsAccess(session, id)
    if (!access.manageBudget) notFound()

    const [usage, activity] = await Promise.all([
      getProjectUsage(session, id),
      getProjectActivity(session, id).catch((error: unknown) => {
        console.error('[projects] the activity could not be read for the usage page:', error)
        return null
      }),
    ])

    return <UsageSettings projectId={id} usage={usage} activity={activity} canEditLimit={access.manageBudget} />
  })
}

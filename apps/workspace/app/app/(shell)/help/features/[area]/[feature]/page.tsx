import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { BackLink, ShellContent } from '@/components/shell'
import { HelpFeaturePage } from '@/features/help'
import { getLocale, getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import { withPageSession } from '@/lib/auth/require-auth'
import { asFeatureId, featureHelp } from '@/lib/features/help'
import { HELP_PATH } from '@/lib/features/help-paths'
import { holderAnywhere, holderInProject } from '@/lib/features/held'
import { chatWith, openProjectId } from '../../../open-project'

export default async function HelpFeature({ params }: { params: Promise<{ area: string; feature: string }> }): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const reader = await holderAnywhere(session)
    const { area, feature } = await params
    const id = asFeatureId(`${area}.${feature}`)
    const projectId = await openProjectId(session)
    const project = projectId ? { id: projectId, holder: await holderInProject(session, projectId) } : null
    const page = id && featureHelp(reader, id, { locale: await getLocale(), project })
    if (!page) notFound()
    const t = await getTranslations(helpCopy)
    return (
      <ShellContent>
        <BackLink fallbackHref={HELP_PATH} fallbackLabel={t('backToHelp')} />
        <HelpFeaturePage page={page} askHref={page.ask && chatWith(page.ask, projectId)} />
      </ShellContent>
    )
  })
}

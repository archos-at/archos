import type { JSX } from 'react'
import { type Metadata } from 'next'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { platformCopy } from '@/i18n/namespaces/platform'
import { PlatformConnect } from '@/features/agent-connect/components'
import { PLATFORM_MCP_RUNBOOK_URL } from '@/features/agent-connect/lib/guide'
import { loadPlatformConnectState } from '@/features/agent-connect/lib/platform-connect-state'
import { HandoverCard } from '@/features/platform/components/handover-card'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(platformCopy)
  return { title: t('sections.agents.title') }
}

export default async function PlatformAgentsPage(): Promise<JSX.Element> {
  const t = await getTranslations(platformCopy)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('sections.agents.title')} subtitle={t('sections.agents.subtitle')} />
      <PlatformConnect state={loadPlatformConnectState()} runbookHref={PLATFORM_MCP_RUNBOOK_URL} />
      <HandoverCard />
    </div>
  )
}

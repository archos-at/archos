import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { BackLink, ShellContent } from '@/components/shell'
import { ConnectAgentCard } from '@/features/agent-connect/components'
import { loadAgentConnectState } from '@/features/agent-connect/lib/connect-state'
import { CONNECT_AGENT_GUIDE_URL } from '@/features/agent-connect/lib/guide'
import { ConnectorsWindow } from '@/features/connectors'
import { getTranslations } from '@/i18n/server'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { withPageSession } from '@/lib/auth/require-auth'
import { isConnectorsEnabled } from '@/lib/authz/feature-flags'

export default async function ConnectorsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isConnectorsEnabled(session)) notFound()
    const t = await getTranslations(connectorsCopy)
    return (
      <ShellContent width="page" data-titled-above="">
        <BackLink fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <ConnectorsWindow elsewhere={<ConnectAgentCard state={loadAgentConnectState(session)} guideHref={CONNECT_AGENT_GUIDE_URL} />} />
      </ShellContent>
    )
  })
}

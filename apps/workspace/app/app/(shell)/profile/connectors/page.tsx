import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BackLink, ShellContent } from '@/components/shell'
import { ConnectorsWindow } from '@/features/connectors'
import { getTranslations } from '@/i18n/server'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { withPageSession } from '@/lib/auth/require-auth'
import { isConnectorsEnabled } from '@/lib/authz/feature-flags'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(connectorsCopy)
  return { title: t('title') }
}

export default async function OwnConnectorsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isConnectorsEnabled(session)) notFound()
    const t = await getTranslations(connectorsCopy)
    return (
      <ShellContent width="page" data-titled-above="">
        <BackLink fallbackHref="/app/profile" fallbackLabel={t('backToProfile')} />
        <ConnectorsWindow />
      </ShellContent>
    )
  })
}

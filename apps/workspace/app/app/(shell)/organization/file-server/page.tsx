import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/ui/page-header'
import { OfficeFileServers } from '@/features/file-server'
import { getTranslations } from '@/i18n/server'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { withPageSession } from '@/lib/auth/require-auth'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { listFileServers } from '@/lib/file-server/connection-service'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(fileServerCopy)
  return { title: t('title') }
}

export default async function OrganizationFileServerPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isFileServerEnabled(session) || !isOrgAdmin(session)) notFound()
    const t = await getTranslations(fileServerCopy)
    const initial = await listFileServers(session).catch((error: unknown) => {
      console.error('[file-server] the servers could not be read for the page:', error)
      return undefined
    })
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('title')} subtitle={t('subtitle')} />
        <OfficeFileServers initial={initial} />
      </div>
    )
  })
}

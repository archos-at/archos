import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { canViewDownloadLog } from '@/lib/authz/organizations'
import { getDownloadLogRetentionDays } from '@/lib/download-log/service'
import { listOrganizationMembers } from '@/lib/organizations/service'
import { PageHeader } from '@/components/ui/page-header'
import { DownloadLogView, type DownloadLogPerson } from '@/features/organization/components/download-log-view'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { noOfficeAccess } from '../no-office-access'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.downloads.title') }
}

export default async function OrganizationDownloadLogPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    if (!canViewDownloadLog(session)) {
      return (
        <div className="flex flex-col gap-6">
          <PageHeader title={t('sections.downloads.title')} subtitle={t('sections.downloads.subtitle')} />
          {await noOfficeAccess(session)}
        </div>
      )
    }

    let people: DownloadLogPerson[] = []
    try {
      people = await listOrganizationMembers(session.organizationId)
    } catch {
      people = []
    }

    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.downloads.title')} subtitle={t('sections.downloads.subtitle')} />
        <DownloadLogView people={people} keptForDays={await getDownloadLogRetentionDays(session.organizationId).catch(() => null)} />
      </div>
    )
  })
}

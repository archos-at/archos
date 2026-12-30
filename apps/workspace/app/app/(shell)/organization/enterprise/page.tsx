import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { NoAccessCard } from '@/components/settings/no-access-card'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { OrgWidgets } from '../org-widgets'
import { OrgReingestFailedCard } from '../org-reingest-failed-card'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.enterprise.title') }
}

export default async function OrganizationEnterprisePage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    const admin = isOrgAdmin(session)
    const connections = {
      canManageSso: session.permissions.includes('widgets:sso:manage'),
      canManageDirectory: session.permissions.includes('widgets:dsync:manage'),
      canManageDomains: session.permissions.includes('widgets:domain-verification:manage'),
      canManageAuditLogs: session.permissions.includes('widgets:audit-log-streaming:manage'),
    }
    const holdsConnections = admin && Object.values(connections).some(Boolean)
    const canReingest = admin && hasPermission(session, ORG_PERMISSIONS.settingsManage)
    const subtitle = holdsConnections
      ? canReingest
        ? 'sections.enterprise.subtitle'
        : 'sections.enterprise.subtitleWithoutReingest'
      : canReingest
        ? 'sections.enterprise.subtitleWithoutConnections'
        : 'sections.enterprise.subtitleNothingToSet'

    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.enterprise.title')} subtitle={t(subtitle)} />

        {admin ? (
          <>
            <OrgWidgets {...connections} />
            {canReingest && <OrgReingestFailedCard />}
          </>
        ) : (
          <NoAccessCard title={t('notAdmin.title')} description={t('notAdmin.description')} />
        )}
      </div>
    )
  })
}

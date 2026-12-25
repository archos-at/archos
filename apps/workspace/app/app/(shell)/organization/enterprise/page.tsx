import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { NoAccessCard } from '@/components/settings/no-access-card'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { OrgWidgets } from '../org-widgets'
import { OrgReingestFailedCard } from '../org-reingest-failed-card'

export default async function OrganizationEnterprisePage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    const admin = isOrgAdmin(session)
    const perms = session.permissions

    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('sections.enterprise.title')}
          subtitle={t('sections.enterprise.subtitle')}
        />

        {admin ? (
          <>
            <OrgWidgets
              canManageSso={perms.includes('widgets:sso:manage')}
              canManageDirectory={perms.includes('widgets:dsync:manage')}
              canManageDomains={perms.includes('widgets:domain-verification:manage')}
              canManageAuditLogs={perms.includes('widgets:audit-log-streaming:manage')}
            />
            <OrgReingestFailedCard />
          </>
        ) : (
          <NoAccessCard title={t('notAdmin.title')} description={t('notAdmin.description')} />
        )}
      </div>
    )
  })
}

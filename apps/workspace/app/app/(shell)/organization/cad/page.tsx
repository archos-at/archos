import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/ui/page-header'
import { ItTextPlace, OfficeComputersCard, OfficeCopiesCard, OfficeCopyingProvider, OfficeReportsCard, OfficeRolloutCard, OfficeUpdatesCard } from '@/features/cad'
import { getLocale, getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { withPageSession } from '@/lib/auth/require-auth'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { canManageMembers, isOrgAdmin } from '@/lib/authz/organizations'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { listInstallers } from '@/lib/cad/installers'
import { officeFacts } from '@/lib/cad/office-facts'
import { officeReportsStanding } from '@/lib/cad/office-reports'
import { officeUpdatesStanding } from '@/lib/cad/office-updates'
import { hostedIn } from '@/lib/legal'
import { modelSharingStanding } from '@/lib/organizations/model-sharing-standing'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.cad.title') }
}

export default async function OrganizationCadPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isCadConnectorEnabled(session)) notFound()
    const t = await getTranslations(organizationCopy)
    const locale = await getLocale()
    const installers = isOrgAdmin(session) ? await listInstallers() : []
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.cad.title')} subtitle={t('sections.cad.subtitle')} />
        <ItTextPlace at={installers.length > 0 ? 'here' : isOrgAdmin(session) ? 'nowhere' : 'withAdmins'}>
          <OfficeCopyingProvider initial={await modelSharingStanding(session.organizationId)} canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}>
            <OfficeComputersCard seesAll={canManageMembers(session)} />
            {installers.length > 0 && <OfficeRolloutCard installers={installers} facts={await officeFacts(session, locale)} />}
            <OfficeUpdatesCard initial={await officeUpdatesStanding(session.organizationId)} canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)} seesComputers={canManageMembers(session)} />
            <OfficeReportsCard initial={await officeReportsStanding(session.organizationId)} canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)} />
            <OfficeCopiesCard storedIn={hostedIn(locale)} />
          </OfficeCopyingProvider>
        </ItTextPlace>
      </div>
    )
  })
}

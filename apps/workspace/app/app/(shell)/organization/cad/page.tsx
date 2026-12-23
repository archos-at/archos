import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/ui/page-header'
import { OfficeComputersCard, OfficeCopiesCard } from '@/features/cad'
import { getLocale, getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { withPageSession } from '@/lib/auth/require-auth'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { canManageMembers } from '@/lib/authz/organizations'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { hostedIn } from '@/lib/legal'
import { modelSharingOn } from '@/lib/organizations/model-sharing'

export default async function OrganizationCadPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isCadConnectorEnabled(session)) notFound()
    const t = await getTranslations(organizationCopy)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.cad.title')} subtitle={t('sections.cad.subtitle')} />
        <OfficeComputersCard seesAll={canManageMembers(session)} />
        <OfficeCopiesCard
          canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}
          initial={await modelSharingOn(session.organizationId)}
          storedIn={hostedIn(await getLocale())}
        />
      </div>
    )
  })
}

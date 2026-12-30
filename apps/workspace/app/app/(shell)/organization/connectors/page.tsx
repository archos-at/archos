import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { UserRoundPlus } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { OfficeConnectors } from '@/features/connectors'
import { OfficeSwitchCard } from '@/features/organization/components/office-switch-card'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { withPageSession } from '@/lib/auth/require-auth'
import { isConnectorsEnabled } from '@/lib/authz/feature-flags'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { listConnectors } from '@/lib/connectors/service'
import { memberConnectorsAllowed } from '@/lib/organizations/member-connectors'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.connectors.title') }
}

export default async function OrganizationConnectorsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isConnectorsEnabled(session)) notFound()
    const t = await getTranslations(organizationCopy)

    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.connectors.title')} subtitle={t('sections.connectors.subtitle')} />

        <OfficeConnectors
          initial={await listConnectors(session).catch((error: unknown) => {
            console.error('[connectors] the list could not be read for the page:', error)
            return undefined
          })}
        />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRoundPlus className="size-4 text-muted-foreground" aria-hidden />
              {t('memberConnectors.title')}
            </CardTitle>
            <CardDescription>{t('memberConnectors.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <OfficeSwitchCard
              kind="memberConnectors"
              canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}
              initial={await memberConnectorsAllowed(session.organizationId)}
            />
          </CardContent>
        </Card>
      </div>
    )
  })
}

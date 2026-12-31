import type { JSX } from 'react'
import { type Metadata } from 'next'
import { FolderX, ScanSearch, ShieldAlert } from 'lucide-react'
import { withPageSession } from '@/lib/auth/require-auth'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { UploadScreeningCard } from '@/features/organization/components/upload-screening-card'
import { DeletedFolderContentCard } from '@/features/organization/components/deleted-folder-content-card'
import type { UploadScreeningState } from '@/adapters/api/upload-screening-client'
import { SUGGESTED_SCREENING_POLICY } from '@/lib/upload-screening/policy'
import { getUploadScreeningPolicy, hasSavedUploadScreeningPolicy } from '@/lib/upload-screening/service'
import { getDeletedFolderContentPolicy } from '@/lib/organizations/deleted-folder-content'
import { OfficeSwitchCard } from '@/features/organization/components/office-switch-card'
import { confidentialReleaseForbidden } from '@/lib/organizations/confidential-release'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.screening.title') }
}

export default async function OrganizationScreeningPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.screening.title')} subtitle={t('sections.screening.subtitle')} />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ScanSearch className="size-4 text-muted-foreground" aria-hidden />
              {t('screening.title')}
            </CardTitle>
            <CardDescription>{t('screening.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <UploadScreeningCard
              canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}
              initial={await screeningOf(session.organizationId)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderX className="size-4 text-muted-foreground" aria-hidden />
              {t('deletedFolderContent.title')}
            </CardTitle>
            <CardDescription>{t('deletedFolderContent.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <DeletedFolderContentCard
              canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}
              initial={await getDeletedFolderContentPolicy(session.organizationId)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-muted-foreground" aria-hidden />
              {t('confidentialRelease.title')}
            </CardTitle>
            <CardDescription>{t('confidentialRelease.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <OfficeSwitchCard
              kind="confidentialRelease"
              canEdit={hasPermission(session, ORG_PERMISSIONS.settingsManage)}
              initial={await confidentialReleaseForbidden(session.organizationId)}
            />
          </CardContent>
        </Card>
      </div>
    )
  })
}

async function screeningOf(organizationId: string): Promise<UploadScreeningState | undefined> {
  try {
    const [policy, saved] = await Promise.all([getUploadScreeningPolicy(organizationId), hasSavedUploadScreeningPolicy(organizationId)])
    return { policy, suggested: !saved, suggestion: SUGGESTED_SCREENING_POLICY }
  } catch (error) {
    console.error('[upload-screening] the rules could not be read for the page:', error)
    return undefined
  }
}

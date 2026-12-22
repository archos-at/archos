import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { PageHeader } from '@/components/ui/page-header'
import { DesignSystemEditor } from '@/features/design-systems'
import { getTranslations } from '@/i18n/server'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(designSystemsCopy)
  return { title: t('title') }
}

export default async function OrganizationDesignPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(designSystemsCopy)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('title')} subtitle={t('subtitle.office')} />
        <DesignSystemEditor
          canManage={hasPermission(session, ORG_PERMISSIONS.designSystemsManage)}
          designsInChat={isSkillsEnabled(session)}
        />
      </div>
    )
  })
}

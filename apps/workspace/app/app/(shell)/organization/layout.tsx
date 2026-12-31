import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import {
  canManageMembers,
  canManageModels,
  canViewAuditLogs,
  canViewDownloadLog,
  isOrgAdmin,
} from '@/lib/authz/organizations'
import { isCadConnectorEnabled, isConnectorsEnabled, isFileServerEnabled, isModelSettingsEnabled } from '@/lib/authz/feature-flags'
import { BackLink, ShellContent } from '@/components/shell'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { PRODUCT_NAME } from '@/lib/brand'
import { organizationCopy } from '@/i18n/namespaces/organization'
import {
  OrganizationNav,
  type OrganizationSectionKey,
} from '@/features/organization/components/organization-nav'

export async function generateMetadata(): Promise<Metadata> {
  const area = (await getTranslations(navCopy))('userMenu.organization')
  return { title: { default: area, template: `%s · ${area} — ${PRODUCT_NAME}` } }
}

export default async function OrganizationLayout({
  children,
}: {
  children: React.ReactNode
}): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    const sections: OrganizationSectionKey[] = ['overview', 'budgets', 'storage', 'screening', 'design', 'quarantine']
    if (isConnectorsEnabled(session)) sections.push('connectors')
    if (canManageMembers(session)) sections.push('access')
    if (isCadConnectorEnabled(session)) sections.push('cad')
    if (isFileServerEnabled(session) && isOrgAdmin(session)) sections.push('fileServer')
    if (canManageModels(session) && isModelSettingsEnabled(session)) sections.push('models')
    if (canViewAuditLogs(session)) sections.push('compliance')
    if (canViewDownloadLog(session)) sections.push('downloads')
    if (isOrgAdmin(session)) sections.push('enterprise')

    return (
      <ShellContent data-titled-above="" width="page">
        <BackLink
          fallbackHref="/app"
          fallbackLabel={t('backToApp')}
        />
        {/* Rail beside the content from `lg`; stacked strip below that. */}
        <div className="flex flex-col gap-6 max-md:gap-3 lg:flex-row lg:gap-8">
          <div className="border-border bg-background max-md:sticky max-md:top-0 max-md:z-20 max-md:-mx-4 max-md:border-b max-md:px-4 max-md:pb-2 lg:w-52 lg:shrink-0">
            <OrganizationNav sections={sections} />
          </div>
          <div className="page-slot min-w-0 flex-1">
            {children}
          </div>
        </div>
      </ShellContent>
    )
  })
}

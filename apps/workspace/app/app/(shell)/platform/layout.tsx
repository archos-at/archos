import type { JSX } from 'react'
import { type Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getUserSession } from '@/lib/auth/session'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { getNavFlags } from '@/lib/authz/nav'
import { BackLink, ShellContent } from '@/components/shell'
import { NoAccessCard } from '@/components/settings/no-access-card'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { PRODUCT_NAME } from '@/lib/brand'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { platformCopy } from '@/i18n/namespaces/platform'
import { PlatformNav } from '@/features/platform/components/platform-nav'
import { isAuthRequired } from '@/lib/auth/auth-required'
import { platformPermissions } from '@/lib/authz/platform'
import { PlatformAccessProvider } from '@/features/platform/platform-access'

export async function generateMetadata(): Promise<Metadata> {
  const area = (await getTranslations(navCopy))('userMenu.platform')
  return { title: { default: area, template: `%s · ${area} — ${PRODUCT_NAME}` } }
}

export default async function PlatformLayout({
  children,
}: {
  children: React.ReactNode
}): Promise<JSX.Element> {
  return runWithTenantSlot(async () => {
    const session = await getUserSession()
    if (!session && isAuthRequired()) {
      redirect('/')
    }
    const navFlags = await getNavFlags(session)
    const t = await getTranslations(platformCopy)
    const tOrg = await getTranslations(organizationCopy)

    const shell = (body: React.ReactNode): JSX.Element => (
      <ShellContent data-titled-above="" width="page">
        <BackLink fallbackHref="/app" fallbackLabel={tOrg('backToApp')} />
        {body}
      </ShellContent>
    )

    if (!navFlags.canManagePlatform) {
      return shell(
        <NoAccessCard title={t('notOwner.title')} description={t('notOwner.description')} />
      )
    }

    const permissions = [...((await platformPermissions(session)) ?? [])]

    return shell(
      <PlatformAccessProvider permissions={permissions}>
        <div className="flex flex-col gap-6 max-md:gap-3 lg:flex-row lg:gap-8">
          <div className="lg:w-52 lg:shrink-0">
            <PlatformNav />
          </div>
          <div className="page-slot min-w-0 flex-1">
            {children}
          </div>
        </div>
      </PlatformAccessProvider>
    )
  })
}

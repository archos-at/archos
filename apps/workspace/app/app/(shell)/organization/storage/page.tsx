import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { StorageUsageCard } from '../storage-usage-card'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.storage.title') }
}

export default async function OrganizationStoragePage(): Promise<JSX.Element> {
  return withPageSession(async () => {
    const t = await getTranslations(organizationCopy)

    return (
      <div className="flex flex-col gap-6" data-after-placeholder="">
        <PageHeader titleClassName="transition-none!" title={t('sections.storage.title')} subtitle={t('sections.storage.subtitle')} />

        <Card>
          <CardContent>
            <StorageUsageCard />
          </CardContent>
        </Card>
      </div>
    )
  })
}

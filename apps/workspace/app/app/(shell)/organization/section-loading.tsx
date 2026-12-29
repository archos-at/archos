'use client'

import type { JSX, ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { UsageSkeleton } from '@/features/budgets/components/usage-overview'
import { QuarantineSkeleton } from '@/features/organization/components/quarantine-queue'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { StorageUsageSkeleton } from './storage-usage-card'

const TITLED: Readonly<Record<string, string>> = {
  access: 'access',
  cad: 'cad',
  compliance: 'compliance',
  connectors: 'connectors',
  'download-log': 'downloads',
  models: 'models',
  screening: 'screening',
}

const HeaderSkeleton = () => (
  <div className="space-y-1 phone:hidden">
    <Skeleton className="h-7 w-48" />
    <Skeleton className="h-5 w-80 max-w-full" />
  </div>
)

const CardSkeleton = ({ children }: { children: ReactNode }) => (
  <Card>
    <CardHeader>
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-4 w-72 max-w-full" />
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>
)

const OverviewShape = ({ header }: { header: ReactNode }) => (
  <>
    {header}
    <Card>
      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {Array.from({ length: 7 }, (_, fact) => (
          <div key={fact}>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-1 h-5 w-40 max-w-full" />
          </div>
        ))}
      </CardContent>
    </Card>
    <CardSkeleton>
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-9 w-28" />
      </div>
    </CardSkeleton>
  </>
)

/** The shape of the organization section on its way. Where the page goes on waiting on its own, this is what it shows. */
export function SectionLoading(): JSX.Element {
  const t = useTranslations(organizationCopy)
  const section = usePathname()?.split('/')[3]
  const titled = section && TITLED[section]

  switch (section) {
    case undefined:
      return <OverviewShape header={<PageHeader title={t('sections.overview.title')} subtitle={t('sections.overview.subtitle')} />} />
    case 'budgets':
      return (
        <>
          <PageHeader title={t('sections.budgets.title')} subtitle={<span className="invisible">{t('sections.budgets.subtitle')}</span>} />
          <Card>
            <CardContent>
              <UsageSkeleton />
            </CardContent>
          </Card>
        </>
      )
    case 'storage':
      return (
        <>
          <PageHeader title={t('sections.storage.title')} subtitle={t('sections.storage.subtitle')} />
          <Card>
            <CardContent>
              <StorageUsageSkeleton />
            </CardContent>
          </Card>
        </>
      )
    case 'quarantine':
      return (
        <>
          <PageHeader title={t('sections.quarantine.title')} subtitle={t('sections.quarantine.subtitle')} />
          <QuarantineSkeleton />
        </>
      )
    case 'enterprise':
      return (
        <>
          <PageHeader title={t('sections.enterprise.title')} subtitle={<span className="invisible">{t('sections.enterprise.subtitle')}</span>} />
          <CardSkeleton>
            <Skeleton className="h-24 w-full" />
          </CardSkeleton>
        </>
      )
    default:
      return (
        <>
          {titled ? <PageHeader title={t(`sections.${titled}.title`)} subtitle={t(`sections.${titled}.subtitle`)} /> : <HeaderSkeleton />}
          <CardSkeleton>
            <Skeleton className="h-24 w-full" />
          </CardSkeleton>
        </>
      )
  }
}

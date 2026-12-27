import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'

export default async function OrganizationLoading(): Promise<JSX.Element> {
  const t = await getTranslations(organizationCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      {/* `PageHeader`: `text-xl` title + one-line `text-sm` subtitle. */}
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="flex flex-col gap-6">
        {/* Overview card: header (title + description) over the 2-column fact
            grid — label eyebrow plus value line per fact. */}
        <div className="flex flex-col gap-6 rounded-lg border border-border bg-card py-6">
          <div className="space-y-1.5 px-6">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
          <div className="grid grid-cols-1 gap-4 px-6 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="h-3 w-24" />
                <Skeleton className="mt-1 h-5 w-40 max-w-full" />
              </div>
            ))}
          </div>
        </div>
        {/* Settings card: header over field rows (label + `h-10` control, the
            display-name input / locale select box) and the save action. */}
        <div className="flex flex-col gap-6 rounded-lg border border-border bg-card py-6">
          <div className="space-y-1.5 px-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
          <div className="space-y-4 px-6">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="h-4 w-32" />
                <Skeleton className="mt-1.5 h-10 w-full rounded-lg" />
              </div>
            ))}
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  )
}

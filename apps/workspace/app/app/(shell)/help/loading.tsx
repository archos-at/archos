import type { JSX } from 'react'
import { ShellContent } from '@/components/shell'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'

export default async function HelpLoading(): Promise<JSX.Element> {
  const t = await getTranslations(helpCopy)
  return (
    <ShellContent aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <Skeleton className="mb-1 h-4 w-28 max-md:hidden" />
      <div className="max-w-2xl space-y-2">
        <Skeleton className="h-7 w-64 max-w-full" />
        <Skeleton className="h-4 w-full" />
      </div>
      {[3, 4].map((lines) => (
        <div key={lines} className="mt-9 max-w-2xl space-y-3">
          <Skeleton className="h-6 w-32" />
          {Array.from({ length: lines }).map((_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ))}
    </ShellContent>
  )
}

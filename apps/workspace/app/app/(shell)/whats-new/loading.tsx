import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Chip, ChipCount } from '@/components/ui/chip'
import { Skeleton } from '@/components/ui/skeleton'
import { ShellContent } from '@/components/shell'
import { AreaFilterRow, WeekEntry, WeekTimeline } from '@/features/whats-new/components'
import { getTranslations } from '@/i18n/server'
import { whatsNewCopy } from '@/i18n/namespaces/whats-new'
import { listReleaseNotes } from '@/lib/release-notes/release-notes'

const CHIP = 'animate-skeleton-shimmer bg-secondary border-transparent motion-reduce:animate-none pointer-coarse:h-8 pointer-coarse:px-3'

export default async function WhatsNewLoading(): Promise<JSX.Element> {
  const t = await getTranslations(whatsNewCopy)
  const areas = listReleaseNotes({}).areas.filter((area) => area.count > 0)
  return (
    <ShellContent aria-busy="true" data-titled-above="">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <Skeleton className="mb-1 h-4 w-28 max-md:hidden" />
      <div className="mb-6 max-md:hidden">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="mt-1 h-10 max-w-2xl" />
      </div>
      <div className="flex flex-col gap-8">
        {/* The words are there unseen, so the row wraps where the filter will. */}
        <div aria-hidden inert>
          <AreaFilterRow aria-label={t('filterLabel')}>
            <li>
              <Chip variant="outline" size="md" className={CHIP}>
                <span className="invisible">{t('allAreas')}</span>
              </Chip>
            </li>
            {areas.map((area) => (
              <li key={area.id}>
                <Chip variant="outline" size="md" className={CHIP}>
                  <span className="invisible">{t(`areas.${area.id}`)}</span>
                  <ChipCount className="invisible">{area.count}</ChipCount>
                </Chip>
              </li>
            ))}
          </AreaFilterRow>
        </div>
        <WeekTimeline>
          {Array.from({ length: 3 }).map((_, i) => (
            <WeekEntry key={i} rail={<Skeleton className="h-12 w-40" />}>
              <Skeleton className="h-4 w-full max-w-prose" />
              <Skeleton className="h-4 w-4/5 max-w-prose" />
              <Skeleton className="h-4 w-32" />
            </WeekEntry>
          ))}
        </WeekTimeline>
      </div>
    </ShellContent>
  )
}

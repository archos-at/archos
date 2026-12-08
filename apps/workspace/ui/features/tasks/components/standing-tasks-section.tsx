import type { JSX } from 'react'
import { CalendarRange, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { SECTION_READING_COLUMN } from '@/components/shell/section-layout'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { Job } from '@/adapters/api/jobs-client'
import { ScheduleCard } from '@/features/jobs/components/schedule-card'

interface StandingTasksSectionProps {
  jobs: readonly Job[]
  loading: boolean
  failed: boolean
  canManageJobs: boolean
  accentOf: (jobId: string) => string | undefined
  onChanged: (next: Job) => void
  onSelect: (job: Job) => void
  onCreate: () => void
  onRetry: () => void
}

export function StandingTasksSection({
  jobs,
  loading,
  failed,
  canManageJobs,
  accentOf,
  onChanged,
  onSelect,
  onCreate,
  onRetry,
}: StandingTasksSectionProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tJobs = useTranslations(jobsCopy)

  return (
    <section
      className={cn(SECTION_READING_COLUMN, 'pb-4 pt-2')}
      aria-label={t('standing.heading')}
    >
      <SectionLabel as="h2" className="mb-2">
        {t('standing.heading')}
      </SectionLabel>
      {loading ? (
        <div className="grid gap-3 lg:grid-cols-2" data-testid="standing-loading" aria-hidden="true">
          {[0, 1].map((row) => (
            <div key={row} className="bg-muted/50 rounded-lg border p-3">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="mt-2.5 h-3.5 w-3/5" />
              <Skeleton className="mt-1.5 h-3.5 w-2/5" />
            </div>
          ))}
        </div>
      ) : failed ? (
        <EmptyState
          icon={CalendarRange}
          tone="destructive"
          title={tJobs('loadError')}
          action={
            <Button variant="secondary" size="sm" onClick={onRetry} data-attr="jobs-retry">
              {tJobs('tryAgain')}
            </Button>
          }
        />
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title={t('standing.emptyTitle')}
          description={t('standing.emptyDescription')}
          action={
            canManageJobs ? (
              <Button size="sm" onClick={onCreate} data-attr="tasks-new">
                <Plus className="size-4" aria-hidden />
                {t('create.task')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2" data-testid="standing-cards">
          {jobs.map((job) => (
            <ScheduleCard
              key={job.id}
              job={job}
              canManage={canManageJobs}
              accent={accentOf(job.id)}
              onChanged={onChanged}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </section>
  )
}

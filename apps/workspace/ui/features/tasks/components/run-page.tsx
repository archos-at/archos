'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { ArrowLeft, CalendarPlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatRelativeTime } from '@/lib/format'
import type { ScheduleDraft } from '@/features/jobs'
import type { TaskRunView } from '../lib/task-view'
import { RunResult } from './run-result'

interface RunPageProps {
  projectId: string
  run: TaskRunView | null
  resolving: boolean
  goneReason: 'deleted' | 'unresolved'
  canManageJobs: boolean
  onPromoteToTask: (draft: ScheduleDraft) => void
  onBack: () => void
}

export function RunPage({ projectId, run, resolving, goneReason, canManageJobs, onPromoteToTask, onBack }: RunPageProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tCommon = useTranslations(commonCopy)
  const { locale } = useLocale()
  const promotable = run !== null && canManageJobs && run.trigger !== 'schedule' && Boolean(run.goal)
  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = run ? `run:${run.id}` : resolving ? 'resolving' : `gone:${goneReason}`
  useSwapFade(frameRef, stateKey)
  useHeightGlide(frameRef, stateKey)

  return (
    <div className="listing-container flex flex-col gap-6 px-4 pb-8 pt-4 md:px-8 [&>*]:max-w-4xl" data-testid="run-page">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground -ml-2.5 self-start"
        onClick={onBack}
        data-testid="run-page-back"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('board.allRuns')}
      </Button>

      <div ref={frameRef} className="flex flex-col gap-6">
        {run ? (
          <>
            <header className="flex flex-col gap-1">
              <h2 className="text-page-title text-balance min-w-0 break-words">{run.title}</h2>
              <span className="text-meta text-muted-foreground">
                {[t(`kind.${run.kind}`), run.requesterName, formatRelativeTime(run.createdAt, locale)].filter(Boolean).join(' · ')}
              </span>
            </header>

            {run.goal && (
              <section className="flex flex-col gap-2" aria-label={t('detail.request')}>
                <SectionLabel as="h3">{t('detail.request')}</SectionLabel>
                <p className="max-w-prose text-sm leading-relaxed" data-testid="run-page-goal">
                  {run.goal}
                </p>
              </section>
            )}

            <RunResult key={run.id} projectId={projectId} run={run} label={t('detail.result')} />

            {promotable && (
              <section className="flex flex-col items-start gap-2" aria-label={t('detail.promote')}>
                <Button
                  variant="secondary"
                  onClick={() => onPromoteToTask({ name: run.title, prompt: run.goal ?? '' })}
                  data-testid="run-page-promote"
                >
                  <CalendarPlus aria-hidden />
                  {t('detail.promote')}
                </Button>
                <p className="text-meta text-muted-foreground max-w-prose">{t('detail.promoteHint')}</p>
              </section>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-2" data-testid="run-page-gone">
            <h2 className="text-page-title">{resolving ? t('detail.loadingTitle') : t('detail.goneTitle')}</h2>
            {resolving ? (
              <p className="text-muted-foreground flex items-center gap-2 text-sm">
                <Spinner size="sm" aria-hidden />
                {tCommon('states.loading')}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">
                {goneReason === 'unresolved' ? t('detail.goneUnresolved') : t('detail.gone')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

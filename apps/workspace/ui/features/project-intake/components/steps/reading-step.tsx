'use client'

import type { JSX } from 'react'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import { cn } from '@/lib/utils'
import { useArrivesOnChange } from '../../hooks/use-arrives-on-change'
import { usePressed } from '../../hooks/use-pressed'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import { foundValues, useArrivalOrder } from '../reading/found-values'
import { FoundValuesFeed } from '../reading/found-values-feed'
import { ReadingChatBand } from '../reading/reading-chat-band'
import {
  AddDocuments,
  ReadingDocumentsBar,
  type AddDocumentsProps,
  type DocumentTools,
} from '../reading/reading-documents-bar'
import { ReadingMilestoneCard } from '../reading/reading-milestone-card'
import {
  documentValues,
  readingDocuments,
  readingMilestones,
  readingOver,
  readingPhase,
  type ReadingPhase,
} from '../reading/reading-milestones'
import type { SetupStepProps } from './types'

export { projectChatHref } from '../reading/reading-chat-band'

const BAND: Record<ReadingPhase, 'reading' | 'ready' | 'failed' | 'waiting'> = {
  waiting: 'waiting',
  waitingWithDocuments: 'reading',
  reading: 'reading',
  ready: 'ready',
  completed: 'ready',
  failed: 'failed',
}

export function ReadingStep({
  view,
  projectId,
  busy,
  canDecide,
  canUpload,
  uploading,
  onFiles,
  onReread,
  onNext,
  onGoTo,
  onLeave,
}: SetupStepProps): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  const [retrying, retry] = usePressed()
  const phase = readingPhase(view)
  const running = phase === 'reading' || phase === 'waitingWithDocuments'
  const values = documentValues(view)
  const arrival = useArrivalOrder(values.map((value) => value.key))
  const shown = foundValues(view, arrival)
  const add: AddDocumentsProps | undefined = canUpload ? { uploading, onFiles } : undefined
  const tools: DocumentTools = {
    reread: canDecide && phase === 'ready' ? { busy, onReread } : undefined,
  }
  const summary = readingOver(phase) ? view.summary : null
  const summaryArrives = useArrivesOnChange(String(Boolean(summary)))
  const feedHeading = shown.some((value) => value.fresh)
    ? t('found.fresh')
    : readingOver(phase)
      ? t('found.sample')
      : t('found.soFar')

  return (
    <div data-testid="setup-step-reading" data-phase={phase}>
      <h1 className={cn(PAGE_TITLE_CLASS, 'lg:pr-10')}>
        {t(`heading.${phase}`)}
      </h1>
      <p className="text-muted-foreground mt-1.5 text-pretty text-sm">
        {t(`lead.${phase}`)}
      </p>

      <div className="mt-6 grid items-start gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.85fr)] md:gap-6">
        <div className="space-y-6">
          {phase === 'waiting' ? (
            add && (
              <div className="text-muted-foreground text-[13px]">
                <AddDocuments {...add} />
              </div>
            )
          ) : (
            <ReadingDocumentsBar
              documents={readingDocuments(view)}
              filedUnread={view.counts.filedUnread ?? 0}
              showUnread={phase === 'ready' || phase === 'completed'}
              tools={tools}
            />
          )}
          <ReadingChatBand projectId={projectId} message={t(`band.${BAND[phase]}`)} notify={running} early={!readingOver(phase)} />
        </div>

        <div className="min-w-0 space-y-6">
          <ReadingMilestoneCard milestones={readingMilestones(view)} />
          {shown.length > 0 && (
            <FoundValuesFeed values={shown} heading={feedHeading} total={values.length} onShowAll={() => onGoTo('profile')} />
          )}
          {summary && (
            <section aria-labelledby="reading-summary" className={summaryArrives} data-testid="reading-summary">
              <SectionLabel as="h2" id="reading-summary">{t('summary.heading')}</SectionLabel>
              <p className="mt-2 max-w-prose whitespace-pre-line text-sm leading-relaxed">{summary}</p>
            </section>
          )}
        </div>
      </div>

      {phase === 'waiting' ? (
        <StepFooter
          primary={
            onNext && (
              <Button data-attr="intake-next" type="button" className={PRIMARY_ACTION_CLASS} onClick={onNext}>
                {t('withoutDocuments')}
                <ArrowRight aria-hidden />
              </Button>
            )
          }
          aside={
            <button type="button" className={ASIDE_ACTION_CLASS} onClick={() => onGoTo('filing')}>
              {t('toFiling')}
            </button>
          }
        />
      ) : phase === 'failed' && canDecide ? (
        <StepFooter
          primary={
            <BusyButton
              type="button"
              className={PRIMARY_ACTION_CLASS}
              icon={<RefreshCw aria-hidden />}
              busy={retrying}
              blocked={busy}
              busyLabel={t('retryBusy')}
              onClick={() => retry(async () => onReread())}
            >
              {t('retry')}
            </BusyButton>
          }
          aside={
            onNext && (
              <button data-attr="intake-next" type="button" className={ASIDE_ACTION_CLASS} onClick={onNext}>
                {t('nextAnyway')}
              </button>
            )
          }
        />
      ) : (
        <StepFooter
          primary={
            running && onLeave ? (
              <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={onLeave} data-attr="intake-background">
                {t('background')}
                <ArrowRight aria-hidden />
              </Button>
            ) : onNext && (
              <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={onNext} data-attr="intake-next">
                {t('next')}
                <ArrowRight aria-hidden />
              </Button>
            )
          }
          aside={add && <AddDocuments {...add} className={ASIDE_ACTION_CLASS} />}
        />
      )}
    </div>
  )
}

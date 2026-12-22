'use client'

import type { JSX } from 'react'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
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
  const arriving = phase === 'waiting' && uploading
  const running = arriving || phase === 'reading' || phase === 'waitingWithDocuments'
  const inBackground = running ? onLeave : undefined
  const advance = inBackground ?? onNext
  const values = documentValues(view)
  const arrival = useArrivalOrder(values.map((value) => value.key))
  const shown = foundValues(view, arrival)
  const add: AddDocumentsProps | undefined = canUpload ? { projectId, uploading, onFiles } : undefined
  const tools: DocumentTools = {
    reread: canDecide && phase === 'ready' ? { busy, onReread } : undefined,
  }
  const feedHeading = shown.some((value) => value.fresh)
    ? t('found.fresh')
    : readingOver(phase)
      ? t('found.sample')
      : t('found.soFar')

  return (
    <div className="mx-auto w-full max-w-[640px] md:pt-2" data-testid="setup-step-reading" data-phase={phase}>
      <h1 className="text-[22px] font-medium md:text-2xl">{t(`heading.${arriving ? 'uploading' : phase}`)}</h1>
      {(phase === 'waiting' || phase === 'waitingWithDocuments' || phase === 'failed') && (
        <p className="text-muted-foreground mt-1.5 text-sm">{t(`lead.${phase === 'waiting' && arriving ? 'uploading' : phase}`)}</p>
      )}

      {phase === 'waiting' ? (
        add && (
          <div className="text-muted-foreground mt-2 text-[13px]">
            <AddDocuments {...add} />
          </div>
        )
      ) : (
        <div className="mt-4">
          <ReadingDocumentsBar documents={readingDocuments(view)} showUnread={phase === 'ready' || phase === 'completed'} tools={tools} />
        </div>
      )}

      <div className="mt-[22px]">
        <ReadingMilestoneCard milestones={readingMilestones(view)} />
      </div>

      {shown.length > 0 && (
        <div className="mt-[22px]">
          <FoundValuesFeed values={shown} heading={feedHeading} total={values.length} onShowAll={() => onGoTo('profile')} />
        </div>
      )}

      {readingOver(phase) && view.summary && (
        <section className="mt-[22px]" aria-labelledby="reading-summary" data-testid="reading-summary">
          <SectionLabel as="h2" id="reading-summary">{t('summary.heading')}</SectionLabel>
          <p className="mt-2 max-w-prose whitespace-pre-line text-sm leading-relaxed">{view.summary}</p>
        </section>
      )}

      <div className="mt-[26px]">
        <ReadingChatBand projectId={projectId} message={t(`band.${arriving ? 'reading' : BAND[phase]}`)} notify={running} early={!readingOver(phase)} />
      </div>

      {phase === 'waiting' && !arriving ? (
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
            advance && (
              <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={advance} data-attr={inBackground ? 'intake-background' : 'intake-next'}>
                {inBackground ? t('inBackground') : t('next')}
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

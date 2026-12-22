'use client'

import type { JSX } from 'react'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import { usePressed } from '../../hooks/use-pressed'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter, StepHeading } from '../setup-frame'
import { foundValues, useArrivalOrder } from '../reading/found-values'
import { FoundValuesFeed } from '../reading/found-values-feed'
import { ReadingChatBand, type BandKind } from '../reading/reading-chat-band'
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

const MANY_DOCUMENTS = 200

const BAND: Record<ReadingPhase, Exclude<BandKind, 'readingMany'>> = {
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
  const documents = readingDocuments(view)
  const many = phase === 'reading' && (documents.total ?? 0) > MANY_DOCUMENTS
  const band: BandKind = arriving ? 'reading' : many ? 'readingMany' : BAND[phase]
  const feedHeading = shown.some((value) => value.fresh)
    ? t('found.fresh')
    : readingOver(phase)
      ? t('found.sample')
      : t('found.soFar')

  return (
    <div className="mx-auto w-full max-w-[1040px]" data-testid="setup-step-reading" data-phase={phase}>
      <StepHeading title={t(`heading.${arriving ? 'uploading' : phase}`)}>{t(`lead.${arriving ? 'uploading' : phase}`)}</StepHeading>

      <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,304px)_minmax(0,1fr)] lg:gap-6">
        <div className="space-y-6">
          {phase === 'waiting' ? (
            add && (
              <div className="text-muted-foreground text-[15px]">
                <AddDocuments {...add} />
              </div>
            )
          ) : (
            <ReadingDocumentsBar
              documents={documents}
              showUnread={phase === 'ready' || phase === 'completed'}
              since={phase === 'reading' && view.readingStartedAt ? Date.parse(view.readingStartedAt) : null}
              tools={tools}
            />
          )}
          <ReadingChatBand projectId={projectId} kind={band} />
        </div>

        <div className="min-w-0 space-y-8">
          <ReadingMilestoneCard milestones={readingMilestones(view)} reading={phase === 'reading'} />

          {shown.length > 0 && (
            <FoundValuesFeed values={shown} heading={feedHeading} total={values.length} onShowAll={() => onGoTo('profile')} />
          )}

          {readingOver(phase) && view.summary && (
            <section aria-labelledby="reading-summary" data-testid="reading-summary">
              <SectionLabel as="h2" id="reading-summary">{t('summary.heading')}</SectionLabel>
              <p className="mt-2 max-w-prose whitespace-pre-line text-[15px] leading-relaxed">{view.summary}</p>
            </section>
          )}
        </div>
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

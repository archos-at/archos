'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { cn } from '@/lib/utils'
import { NoteDot, PRIMARY_ACTION_CLASS, StepFooter, type StepProgress } from '../setup-frame'

export interface QuestionPosition {
  index: number
  total: number
  why: ReactNode
  decisive: boolean
  building: string | null
}

export interface RoundFooter {
  progress: StepProgress
  rest: ReactNode
}

export interface QuestionActions {
  canDecide: boolean
  busy: boolean
  canSubmit: boolean
  submitting: boolean
  onSubmit: () => void
  unknown?: { label: string; pending: boolean; onPress: () => void }
  later: { label: string; onPress: () => void }
}

const SIDE_ACTION = 'h-12 px-4 text-[15px] font-normal max-md:flex-1'

export function QuestionShell({
  testId,
  position,
  title,
  description,
  meta,
  children,
  beside = false,
  actions,
  handIn,
  footer,
  after,
}: {
  testId: string
  position: QuestionPosition
  title: string
  description?: string
  meta?: string
  children: ReactNode
  beside?: boolean
  actions: QuestionActions
  handIn?: ReactNode
  footer: RoundFooter
  after?: ReactNode
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { unknown, later } = actions
  return (
    <section
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      className="md:bg-card w-full min-w-0 md:rounded-surface md:p-8 md:shadow-xs"
    >
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="text-muted-foreground tabular-nums">{t('card.position', { index: position.index, total: position.total })}</span>
        <Chip variant={position.decisive ? 'warning' : 'muted'} className="rounded-control">
          {position.decisive && <NoteDot />}
          {position.why}
        </Chip>
      </p>
      {position.building && <p className="text-muted-foreground mt-4 text-[15px] font-medium">{position.building}</p>}
      <h2
        id={`${testId}-title`}
        className={cn('hyphens-auto text-pretty break-words text-[22px] font-medium leading-tight md:text-[26px]', position.building ? 'mt-1' : 'mt-4')}
      >
        {title}
      </h2>
      {description && <p className="text-muted-foreground mt-3 text-pretty text-[15px] leading-normal">{description}</p>}
      {meta && <p className="text-muted-foreground mt-1.5 text-xs">{meta}</p>}

      <div className={cn('mt-6 flex gap-3', beside ? 'flex-wrap items-start' : 'flex-col')}>
        <div className={beside ? 'min-w-[min(100%,9rem)] flex-1' : undefined}>{children}</div>
        <div className="flex flex-wrap gap-3 max-md:w-full" data-testid="question-actions">
          {unknown && (
            <BusyButton
              type="button"
              variant="secondary"
              className={SIDE_ACTION}
              disabled={!actions.canDecide}
              busy={unknown.pending}
              blocked={actions.busy}
              busyLabel={t('card.unknownBusy')}
              aria-label={unknown.label}
              onClick={unknown.onPress}
            >
              {t('card.unknown')}
            </BusyButton>
          )}
          <Button type="button" variant="secondary" className={SIDE_ACTION} aria-label={later.label} onClick={later.onPress} data-attr="intake-question-later">
            {t('card.later')}
          </Button>
        </div>
      </div>

      {handIn && (
        <>
          <p className="text-muted-foreground before:bg-border/70 after:bg-border/70 my-6 flex items-center gap-4 text-sm before:h-px before:flex-1 after:h-px after:flex-1">
            {t('or')}
          </p>
          {handIn}
        </>
      )}
      {after}

      <StepFooter
        primary={
          <BusyButton
            type="button"
            className={PRIMARY_ACTION_CLASS}
            disabled={!actions.canDecide || !actions.canSubmit}
            busy={actions.submitting}
            blocked={actions.busy}
            busyLabel={t('card.submitting')}
            onClick={actions.onSubmit}
            trailingIcon={<ArrowRight aria-hidden />}
          >
            {t('card.submit')}
          </BusyButton>
        }
        aside={footer.rest}
        progress={footer.progress}
      />
    </section>
  )
}

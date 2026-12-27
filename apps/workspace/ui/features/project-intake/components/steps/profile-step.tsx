'use client'

import type { JSX } from 'react'
import { useRef, useState } from 'react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { ClosingIntent, IntakeView } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { usePressed } from '../../hooks/use-pressed'
import { openGaps } from '../../lib/question-round'
import { askedContradictions, classifyingContradictions } from '../../lib/contradictions'
import { formatMonth } from '../completed-note'
import { BuildingsCard, type ChangeBuilding } from '../profile/buildings-card'
import { ClassCard } from '../profile/class-card'
import { ContestedCard } from '../profile/contested-value'
import { GapsCard } from '../profile/gaps-card'
import { FindingsCard } from '../profile/findings-card'
import { MailAddressCard } from '../profile/mail-address-card'
import { finishDecisions } from '../profile/profile-review'
import { RulesCard } from '../profile/rules-card'
import { PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import type { SetupStepProps } from './types'

export interface ProfileStepProps extends SetupStepProps {
  onComplete: () => Promise<boolean>
  onChangeBuilding: ChangeBuilding
}

export function ProfileStep({ view, projectId, canDecide, busy, onDecide, onComplete, onChangeBuilding, onGoTo }: ProfileStepProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const decide = { canDecide, busy, onDecide }
  const finished = view.status === 'completed'
  const working = finished && view.mode !== 'closing'
  const inSetup = !finished && view.mode !== 'closing'
  const [gapsOpen, setGapsOpen] = useState(false)
  const gapsRef = useRef<HTMLDivElement>(null)
  const toResolve = inSetup ? classifyingContradictions(view) : working ? [] : view.contradictions
  const asked = working ? askedContradictions(view) : inSetup ? toResolve : []
  const askedKeys = new Set(asked.map((item) => item.key))
  const marked = new Set(working || inSetup ? view.contradictions.filter((item) => !askedKeys.has(item.key)).map((item) => item.key) : [])
  const onAnswer = (): void => {
    if (!working) return onGoTo('questions')
    setGapsOpen(true)
    gapsRef.current?.scrollIntoView?.({ block: 'start' })
  }
  return (
    <div data-testid="setup-step-profile">
      <h1 className={cn(PAGE_TITLE_CLASS, 'mb-5 lg:pr-10')}>{t('heading')}</h1>
      {working && asked.length > 0 && (
        <div className="mb-4 md:mb-5">
          <ContestedCard asked={asked} marked={marked.size} {...decide} />
        </div>
      )}
      {(canDecide || view.buildings.length > 1 || view.proposedBuildings.length > 0) && (
        <div className="mb-4 md:mb-5">
          <BuildingsCard
            buildings={view.buildings}
            proposals={view.proposedBuildings}
            derivations={view.derivations}
            canDecide={canDecide}
            busy={busy}
            onChangeBuilding={onChangeBuilding}
            onAnswer={onAnswer}
          />
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] md:gap-5">
        <ClassCard derivations={view.derivations} buildings={view.buildings} onAnswer={onAnswer} />
        <RulesCard view={view} />
      </div>
      {toResolve.length > 0 && (
        <p className="text-muted-foreground mt-4 flex flex-wrap items-center gap-x-2 text-[13px] md:mt-5" data-testid="profile-contradictions">
          <span>{t('contradictions.open', { count: toResolve.length })}</span>
          <Button type="button" variant="inline" className="touch-target text-[13px]" onClick={() => onGoTo('questions')}>
            {t('contradictions.resolve')}
          </Button>
        </p>
      )}
      <div className="mt-4 md:mt-5">
        <FindingsCard
          projectId={projectId}
          groups={view.groups}
          derivations={view.derivations}
          buildings={view.buildings}
          reading={view.status === 'reading'}
          editable={working || !finished}
          marked={marked}
          open={working}
          {...decide}
        />
      </div>
      {working && (
        <div ref={gapsRef} className="mt-4 empty:hidden md:mt-5">
          <GapsCard gaps={openGaps(view)} open={gapsOpen} onOpenChange={setGapsOpen} {...decide} />
        </div>
      )}
      <div className="mt-4 empty:hidden md:mt-5">
        <MailAddressCard projectId={projectId} />
      </div>
      <FinishFooter view={view} canDecide={canDecide} busy={busy} onDecide={onDecide} onComplete={onComplete} />
    </div>
  )
}

function nothingToReview(view: IntakeView): boolean {
  return view.counts.suggested === 0 && view.contradictions.length === 0 && view.questions.length === 0
}

export function canFinish(view: IntakeView): boolean {
  if (view.status === 'completed' || !view.canComplete) return false
  return view.status === 'ready' || !nothingToReview(view)
}

function FinishFooter({
  view,
  canDecide,
  busy,
  onDecide,
  onComplete,
}: Pick<ProfileStepProps, 'view' | 'canDecide' | 'busy' | 'onDecide' | 'onComplete'>): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const tIntake = useTranslations(projectIntakeCopy)
  const [finishing, finish] = usePressed()
  const [asking, setAsking] = useState(false)
  const closing = view.closing
  const decisions = canDecide ? finishDecisions(view) : []
  const takeAndFinish = async (): Promise<boolean> => {
    if (decisions.length > 0 && !(await onDecide(decisions))) return false
    return onComplete()
  }
  const primary = canFinish(view) ? (
    <BusyButton
      type="button"
      className={PRIMARY_ACTION_CLASS}
      busy={finishing}
      blocked={busy}
      busyLabel={tIntake('busy.complete')}
      onClick={() => (closing ? setAsking(true) : finish(takeAndFinish))}
      data-testid="profile-finish"
    >
      {decisions.length > 0 ? t('finish.takeAll') : t('finish.button')}
    </BusyButton>
  ) : undefined
  return (
    <>
      <StepFooter
        primary={primary}
        note={primary ? (decisions.length > 0 ? t('finish.noteTakeAll') : t('finish.note')) : undefined}
      />
      {closing && (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('finish.closingTitle')}
          description={<ClosingDescription closing={closing} />}
          confirmLabel={t('finish.confirm')}
          cancelLabel={t('finish.cancel')}
          tone="warning"
          pending={busy}
          onConfirm={async () => {
            if (await takeAndFinish()) setAsking(false)
          }}
        />
      )}
    </>
  )
}

function ClosingDescription({ closing }: { closing: ClosingIntent }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const tIntake = useTranslations(projectIntakeCopy)
  const tProjects = useTranslations(projectsCopy)
  const period = closing.startedOn
    ? tIntake('complete.period', { from: formatMonth(closing.startedOn), to: formatMonth(closing.endedOn) })
    : tIntake('complete.periodEnd', { to: formatMonth(closing.endedOn) })
  return <>{t('finish.closingDescription', { outcome: tProjects(`lifecycle.outcome.${closing.outcome}`), period })}</>
}

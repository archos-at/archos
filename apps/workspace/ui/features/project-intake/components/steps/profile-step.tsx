'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useLocale, useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { ClosingIntent, IntakeView } from '@/lib/project-intake/types'
import { usePressed } from '../../hooks/use-pressed'
import { formatMonth } from '../completed-note'
import { BuildingsCard, type ChangeBuilding } from '../profile/buildings-card'
import { ClassCard, inputLabel } from '../profile/class-card'
import { FindingsCard } from '../profile/findings-card'
import { MailAddressCard } from '../profile/mail-address-card'
import { classOpen, finishDecisions, leadDerivation } from '../profile/profile-review'
import { RulesCard } from '../profile/rules-card'
import { useSourceDocuments } from '../questions/round-questions'
import { NoteDot, PRIMARY_ACTION_CLASS, StepFooter, StepHeading } from '../setup-frame'
import type { SetupStepProps } from './types'

export interface ProfileStepProps extends SetupStepProps {
  onComplete: () => Promise<boolean>
  onChangeBuilding: ChangeBuilding
}

export function ProfileStep({ view, projectId, canDecide, busy, onDecide, onComplete, onChangeBuilding, onGoTo }: ProfileStepProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const whereOf = useSourceDocuments()
  const { locale } = useLocale()
  const decide = { canDecide, busy, onDecide }
  const several = view.buildings.length > 1
  const [picked, setPicked] = useState<string | null>(null)
  const known = picked !== null && view.buildings.some((building) => building.id === picked)
  const chosen = known ? picked : (leadDerivation(view.derivations)?.buildingId ?? view.buildings[0]?.id ?? null)
  const derivation = view.derivations.find((candidate) => candidate.buildingId === chosen) ?? null
  const needs = [...view.questions, ...view.openQuestions]
  const missing =
    derivation && classOpen(derivation)
      ? derivation.missing.map((key) => {
          const need = needs.find((candidate) => candidate.key === key)
          return { key, label: inputLabel(t, locale, key), where: need ? whereOf(need) : null }
        })
      : []
  const answer = (): void => onGoTo('questions')
  const buildingsCard = (
    <BuildingsCard
      buildings={view.buildings}
      proposals={view.proposedBuildings}
      derivations={view.derivations}
      canDecide={canDecide}
      busy={busy}
      onChangeBuilding={onChangeBuilding}
      chosen={chosen}
      onChoose={setPicked}
    />
  )
  return (
    <div className="mx-auto w-full max-w-[1040px]" data-testid="setup-step-profile">
      <StepHeading title={t('heading')}>{t('lead')}</StepHeading>
      {view.contradictions.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center gap-x-2.5 text-sm" data-testid="profile-contradictions">
          <NoteDot />
          <span>{t('contradictions.open', { count: view.contradictions.length })}</span>
          <Button type="button" variant="inline" className="touch-target text-sm" onClick={answer}>
            {t('contradictions.resolve')}
          </Button>
        </p>
      )}
      <div className="mt-6 grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-6">
        <div className="space-y-4">
          {several && buildingsCard}
          <ClassCard
            derivation={derivation}
            building={several ? (view.buildings.find((building) => building.id === chosen)?.name ?? null) : null}
            onAnswer={canDecide ? answer : undefined}
          />
          {!several && buildingsCard}
          <RulesCard view={view} />
        </div>
        <div className="min-w-0 space-y-4">
          <FindingsCard
            projectId={projectId}
            groups={view.groups}
            derivations={view.derivations}
            buildings={view.buildings}
            chosen={chosen}
            missing={missing}
            reading={view.status === 'reading'}
            editable
            {...decide}
          />
          <MailAddressCard projectId={projectId} />
        </div>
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
  const open = view.derivations.filter(classOpen)
  const names = open.flatMap(({ buildingId }) => view.buildings.find((building) => building.id === buildingId)?.name ?? [])
  const openNote = view.buildings.length > 1 ? t('finish.openOf', { names: names.join(', ') }) : t('finish.open')
  return (
    <>
      <StepFooter
        primary={primary}
        attention={open.length > 0}
        note={primary ? (open.length > 0 ? openNote : decisions.length > 0 ? t('finish.noteTakeAll') : t('finish.note')) : undefined}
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

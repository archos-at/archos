'use client'

import { useEffect, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveProjectStartMonth } from '@/adapters/api/project-record-client'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Input } from '@/components/ui/input'
import { MonthInput } from '@/components/ui/month-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLocale, useTranslations } from '@/i18n'
import { intakeProjectStepCopy } from '@/i18n/namespaces/intake-project-step'
import type { IntakeDecision, IntakeView, ProcedureDateView } from '@/lib/project-intake/types'
import { isMonth, type Month } from '@/lib/projects/month'
import type { ProjectBasics } from '@/lib/projects/participants-client'
import type { ProjectRecordView } from '@/lib/projects/project-record-types'
import { dateDecisions, PROCEDURE_STAGES, shownDay, STAGE_DATES, stageDecisions, stageOf, type ProcedureStage } from './procedure-stage'
import { FactRow } from './step-card'

export interface ProcedureRowsProps {
  view: IntakeView
  projectId: string
  project: ProjectBasics | null
  peopleRecord: ProjectRecordView | null
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onRecordChanged: () => void
}

const todayDay = (): string => new Date().toISOString().slice(0, 10)

export function ProcedureRows({ view, projectId, project, peopleRecord, canDecide, busy, onDecide, onRecordChanged }: ProcedureRowsProps): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  const closed = project?.status === 'closed' || view.closing !== null
  const stated = stageOf(view.procedure, closed)
  const [chosen, setChosen] = useState<ProcedureStage | null>(null)
  const stage = closed ? 'closed' : (chosen ?? stated)
  const procedure = view.procedure

  const decide = async (decisions: IntakeDecision[]): Promise<boolean> => {
    if (decisions.length === 0) return true
    const ok = await onDecide(decisions)
    if (!ok) toast.error(t('stage.saveFailed'))
    return ok
  }

  const choose = async (next: string): Promise<void> => {
    const to = PROCEDURE_STAGES.find((entry) => entry === next)
    if (!to || to === stage || to === 'closed') return
    setChosen(to)
    if (!(await decide(stageDecisions(procedure, to)))) setChosen(null)
  }

  return (
    <>
      <FactRow label={t('stage.label')} data-testid="project-step-stage" data-stage={stage}>
        <ToggleGroup
          type="single"
          segmented
          size="sm"
          value={stage}
          aria-label={t('stage.aria')}
          disabled={!canDecide || busy}
          onValueChange={(value) => {
            if (value) void choose(value)
          }}
          className="flex-wrap"
        >
          {PROCEDURE_STAGES.map((value) => (
            <ToggleGroupItem key={value} value={value} disabled={closed ? value !== 'closed' : value === 'closed'}>
              {t(`stage.options.${value}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {!closed && <p className="text-muted-foreground mt-1.5 text-xs">{t('stage.closedInOverview')}</p>}
      </FactRow>
      {STAGE_DATES[stage].map((row) => {
        if (row === 'projectStart')
          return closed ? (
            <MonthRow key={row} label={t('stage.projectStart')} month={view.closing?.startedOn ?? peopleRecord?.startedOn ?? null} testId="project-step-start" />
          ) : (
            <ProjectStartRow key={row} projectId={projectId} peopleRecord={peopleRecord} onChanged={onRecordChanged} />
          )
        if (row === 'projectEnd')
          return <MonthRow key={row} label={t('stage.projectEnd')} month={view.closing?.endedOn ?? peopleRecord?.endedOn ?? null} testId="project-step-end" />
        const date = row === 'filedOn' ? procedure?.filedOn : procedure?.decidedOn
        if (!date) return null
        return (
          <DateRow
            key={row}
            label={t(`stage.${row}`)}
            help={row === 'filedOn' ? t('stage.filedHelp') : null}
            date={date}
            canDecide={canDecide}
            busy={busy}
            testId={row === 'filedOn' ? 'project-step-filed-on' : 'project-step-decided-on'}
            onAnswer={(answer) => void decide(dateDecisions(date, answer))}
            onAccept={() => void decide([{ key: date.key, action: 'confirm' }])}
          />
        )
      })}
    </>
  )
}

function MonthRow({ label, month, testId }: { label: string; month: Month | null; testId: string }): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  const { locale } = useLocale()
  const shown = (value: Month): string =>
    new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}-01T00:00:00Z`))
  return (
    <FactRow label={label} data-testid={testId}>
      {month ? shown(month) : <span className="text-muted-foreground">{t(testId === 'project-step-end' ? 'stage.running' : 'stage.notKnown')}</span>}
    </FactRow>
  )
}

function ProjectStartRow({
  projectId,
  peopleRecord,
  onChanged,
}: {
  projectId: string
  peopleRecord: ProjectRecordView | null
  onChanged: () => void
}): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  const { locale } = useLocale()
  const [pending, setPending] = useState(false)
  if (!peopleRecord?.canEdit) return <MonthRow label={t('stage.projectStart')} month={peopleRecord?.startedOn ?? null} testId="project-step-start" />

  const save = async (value: Month | null): Promise<void> => {
    setPending(true)
    const ok = await saveProjectStartMonth(projectId, value).then(
      () => true,
      () => false
    )
    setPending(false)
    if (!ok) return void toast.error(t('stage.saveFailed'))
    onChanged()
  }

  return (
    <FactRow label={t('stage.projectStart')} data-testid="project-step-start">
      <div className="flex flex-wrap items-center gap-2">
        <MonthInput
          id="project-step-start-input"
          value={peopleRecord.startedOn ?? ''}
          onChange={(value) => void save(isMonth(value) ? value : null)}
          locale={locale}
          monthLabel={t('stage.month')}
          yearLabel={t('stage.year')}
          placeholder={{ month: t('stage.month'), year: t('stage.year') }}
          disabled={pending}
          className="min-w-0 flex-wrap"
        />
        <UnknownButton data-attr="intake-start-unknown" pressed={!peopleRecord.startedOn} disabled={pending} onClick={() => void save(null)} />
      </div>
    </FactRow>
  )
}

function UnknownButton({
  pressed,
  disabled,
  onClick,
  'data-attr': dataAttr,
}: {
  pressed: boolean
  disabled: boolean
  onClick: () => void
  'data-attr': string
}): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  return (
    <Button
      type="button"
      data-attr={dataAttr}
      variant={pressed ? 'secondary' : 'ghost'}
      size="sm"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className="h-8 px-2.5 text-[13px] font-normal"
    >
      {t('stage.unknown')}
    </Button>
  )
}

function DateRow({
  label,
  help,
  date,
  canDecide,
  busy,
  testId,
  onAnswer,
  onAccept,
}: {
  label: string
  help: string | null
  date: ProcedureDateView
  canDecide: boolean
  busy: boolean
  testId: string
  onAnswer: (answer: string | 'unknown') => void
  onAccept: () => void
}): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  const { locale } = useLocale()
  const day = shownDay(date)
  const [draft, setDraft] = useState(day ?? '')
  useEffect(() => setDraft(day ?? ''), [day])
  const suggested = date.state === 'suggested'
  const inputId = `${testId}-input`

  if (!canDecide) {
    const text = day
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
      : t(date.state === 'unknown' ? 'stage.notKnown' : 'stage.open')
    return (
      <FactRow label={label} data-testid={testId} data-state={date.state}>
        {day ? text : <span className="text-muted-foreground">{text}</span>}
      </FactRow>
    )
  }

  const commit = (): void => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(draft) && draft !== day) onAnswer(draft)
  }

  return (
    <FactRow label={label} data-testid={testId} data-state={date.state}>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={inputId}
          type="date"
          aria-label={label}
          className="h-8 w-[160px]"
          value={draft}
          max={todayDay()}
          disabled={busy}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
          }}
        />
        <UnknownButton data-attr="intake-date-unknown" pressed={date.state === 'unknown'} disabled={busy} onClick={() => onAnswer('unknown')} />
      </div>
      {suggested && (
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <Chip size="sm" variant="info">
            {t('stage.suggested')}
          </Chip>
          <Button type="button" data-attr="intake-date-accept" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={onAccept}>
            {t('stage.accept')}
          </Button>
        </span>
      )}
      {help && <p className="text-muted-foreground mt-1.5 text-xs">{help}</p>}
    </FactRow>
  )
}

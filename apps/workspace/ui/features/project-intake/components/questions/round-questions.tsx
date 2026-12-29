'use client'

import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { FileWarning } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { QuestionControl } from '@/features/projects/components/intake-question-field'
import { useLocale, useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { isIntakeAnswerProvided } from '@/lib/project-profile/intake-conditions'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import type { IntakeDecision, Need, Suggestion } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { usePressed } from '../../hooks/use-pressed'
import { displayValue, questionOfNeed } from '../../lib/display'
import { choiceDecision, ContradictionChoice, optionsOf } from './contradiction-choice'
import { HandInRow } from './hand-in-row'
import { QuestionShell, type QuestionPosition, type RoundFooter } from './question-shell'

interface RoundQuestionProps {
  position: QuestionPosition
  footer: RoundFooter
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onFiles?: (files: File[], info?: DropInfo) => void
  onDone: (value: string) => void
  onPutOff: () => void
  after?: ReactNode
  arrives?: string
}

const emptyDraft = (need: Need): ProjectPrimitiveValue => (need.type === 'multi_select' ? [] : '')

function NeedControl({
  need,
  value,
  onChange,
}: {
  need: Need
  value: ProjectPrimitiveValue
  onChange: (value: ProjectPrimitiveValue) => void
}): JSX.Element {
  const question = useMemo(() => {
    const { why: _why, ...rest } = questionOfNeed(need)
    return rest
  }, [need])
  return (
    <div
      data-testid={`intake-need-${need.key}`}
      className={cn(
        '[&_[aria-pressed]]:min-h-12 [&_[aria-pressed]]:min-w-[120px] [&_[aria-pressed]]:text-[15px]',
        'max-md:[&_[aria-pressed]]:flex-1 max-md:[&_[role=group]]:w-full',
        '[&>div>div:first-child]:sr-only'
      )}
    >
      <QuestionControl
        question={question}
        answerKey={need.key}
        answers={{ [need.key]: value }}
        error={null}
        onSetAnswer={(_key, next) => onChange(next)}
        onSetMode={() => undefined}
      />
    </div>
  )
}

function useWhere(): (documents: readonly string[]) => string | null {
  const t = useTranslations(intakeQuestionsStepCopy)
  return (documents) => (documents.length === 0 ? null : documents.slice(0, 2).join(` ${t('or')} `))
}

function useSourceDocuments(): (need: Need) => string | null {
  const t = useTranslations(intakeQuestionsStepCopy)
  const where = useWhere()
  return (need) =>
    need.sourceDocuments?.length
      ? where(need.sourceDocuments.map((kind) => t(`documents.${kind}`)))
      : where(need.foundIn)
}

function UnreadableSources({ sources }: { sources: NonNullable<Need['unreadable']> }): JSX.Element | null {
  const t = useTranslations(intakeQuestionsStepCopy)
  const failed = sources.filter((source) => source.reason === 'failed').map((source) => source.fileName)
  const partial = sources.filter((source) => source.reason === 'partial').map((source) => source.fileName)
  if (failed.length + partial.length === 0) return null
  return (
    <Alert variant="warning" role="status" data-testid="unreadable-sources">
      <FileWarning aria-hidden />
      <AlertDescription className="text-foreground">
        {failed.length > 0 && <p>{t('unreadable.failed', { files: failed.join(', ') })}</p>}
        {partial.length > 0 && <p>{t('unreadable.partial', { files: partial.join(', ') })}</p>}
      </AlertDescription>
    </Alert>
  )
}

export function NeedQuestion({ need, ...props }: RoundQuestionProps & { need: Need }): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  const documentsOf = useSourceDocuments()
  const documents = documentsOf(need)
  const ask = documents ? t('handIn.ask', { documents, purpose: props.position.why }) : null
  const unreadable = need.unreadable?.length ? <UnreadableSources sources={need.unreadable} /> : null
  const [draft, setDraft] = useState<ProjectPrimitiveValue>(() => emptyDraft(need))
  const [submitting, submit] = usePressed()
  const [skipping, skip] = usePressed()
  const { onDecide, onDone, onFiles } = props
  return (
    <QuestionShell
      testId={`intake-question-${need.key}`}
      position={props.position}
      title={need.label}
      description={need.why}
      footer={props.footer}
      after={props.after}
      arrives={props.arrives}
      actions={{
        canDecide: props.canDecide,
        busy: props.busy,
        canSubmit: isIntakeAnswerProvided(draft),
        submitting,
        onSubmit: () =>
          submit(async () => {
            if (await onDecide([{ key: need.key, action: 'answer', value: draft }])) onDone(displayValue(need.key, draft, locale))
          }),
        skipLabel: t('card.unknown'),
        skipBusyLabel: t('card.unknownBusy'),
        skipAria: t('card.unknownAria', { label: need.label }),
        skipping,
        onSkip: () =>
          skip(async () => {
            if (await onDecide([{ key: need.key, action: 'unknown' }])) onDone(t('value.unknown'))
          }),
      }}
      handIn={
        onFiles || unreadable ? (
          <div className="space-y-3">
            {unreadable}
            {onFiles && (
              <HandInRow
                where={documents}
                ask={ask}
                label={need.label}
                onFiles={onFiles}
                onHandedIn={() => onDone(t('value.handedIn'))}
                disabled={!props.canDecide}
              />
            )}
          </div>
        ) : undefined
      }
    >
      <NeedControl need={need} value={draft} onChange={setDraft} />
    </QuestionShell>
  )
}

export function useContradictionTitle(): (item: Suggestion) => string {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  return (item) => {
    const values = optionsOf(item, locale).map((option) => option.display)
    const last = values.pop() ?? ''
    const choice = values.length > 0 ? `${values.join(', ')} ${t('or')} ${last}` : last
    return t('contradiction.title', { label: item.label, values: choice })
  }
}

export function ContradictionQuestion({
  item,
  ...props
}: RoundQuestionProps & { item: Suggestion }): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  const title = useContradictionTitle()
  const options = optionsOf(item, locale)
  const [picked, setPicked] = useState<string>('')
  const [submitting, submit] = usePressed()
  const { onDecide, onDone, onPutOff } = props
  const chosen = options.find((option) => option.id === picked)
  return (
    <QuestionShell
      testId={`intake-contradiction-${item.key}`}
      position={props.position}
      title={title(item)}
      description={t('contradiction.description')}
      footer={props.footer}
      after={props.after}
      arrives={props.arrives}
      actions={{
        canDecide: props.canDecide,
        busy: props.busy,
        canSubmit: chosen !== undefined,
        submitting,
        onSubmit: () =>
          submit(async () => {
            if (!chosen) return
            if (await onDecide([choiceDecision(item, chosen)])) onDone(chosen.display)
          }),
        skipLabel: t('card.later'),
        skipBusyLabel: t('card.later'),
        skipAria: t('card.laterAria', { label: item.label }),
        skipping: false,
        onSkip: onPutOff,
      }}
    >
      <ContradictionChoice
        item={item}
        picked={picked}
        onPick={setPicked}
        disabled={!props.canDecide}
        label={t('contradiction.choose')}
      />
    </QuestionShell>
  )
}

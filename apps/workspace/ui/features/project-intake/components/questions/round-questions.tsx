'use client'

import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { FileWarning } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { QuestionControl } from '@/features/projects/components/intake-question-field'
import { useLocale, useTranslations, type Locale } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { isIntakeAnswerProvided } from '@/lib/project-profile/intake-conditions'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import type { DocumentRequest, IntakeDecision, Need, ProfileEvidence, Suggestion } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { usePressed } from '../../hooks/use-pressed'
import { displayValue, questionOfNeed } from '../../lib/display'
import { EvidenceChips } from '../evidence-chips'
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
}

const emptyDraft = (need: Need): ProjectPrimitiveValue => (need.type === 'multi_select' ? [] : '')

function NeedControl({
  need,
  value,
  onChange,
  labelled,
}: {
  need: Need
  value: ProjectPrimitiveValue
  onChange: (value: ProjectPrimitiveValue) => void
  labelled: boolean
}): JSX.Element {
  const question = useMemo(() => {
    const { why: _why, ...rest } = questionOfNeed(need)
    return rest
  }, [need])
  return (
    <div
      data-testid={`intake-need-${need.key}`}
      className={cn(
        '[&_[role=combobox]]:h-12 [&_[role=combobox]]:text-base [&_input]:h-12 [&_input]:text-base',
        '[&_[aria-pressed]]:min-h-12 [&_[aria-pressed]]:min-w-[96px] [&_[aria-pressed]]:text-[15px]',
        'max-md:[&_[aria-pressed]]:flex-1 max-md:[&_[role=group]]:w-full',
        !labelled && '[&>div>div:first-child]:sr-only'
      )}
    >
      <QuestionControl
        question={question}
        answerKey={need.key}
        answers={{ [need.key]: value }}
        error={null}
        onSetAnswer={(_key, next) => onChange(next)}
        onSetMode={() => undefined}
        unitInside
      />
    </div>
  )
}

const where = (documents: readonly string[]): string | null => (documents.length === 0 ? null : documents.slice(0, 2).join(', '))

export function useSourceDocuments(): (need: Need) => string | null {
  const t = useTranslations(intakeQuestionsStepCopy)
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
  const unreadable = need.unreadable?.length ? <UnreadableSources sources={need.unreadable} /> : null
  const [draft, setDraft] = useState<ProjectPrimitiveValue>(() => emptyDraft(need))
  const [submitting, submit] = usePressed()
  const [skipping, skip] = usePressed()
  const { onDecide, onDone, onFiles, onPutOff } = props
  return (
    <QuestionShell
      testId={`intake-question-${need.key}`}
      position={props.position}
      title={need.label}
      description={need.why}
      beside={need.type !== 'multi_select' && need.type !== 'textarea'}
      footer={props.footer}
      after={props.after}
      actions={{
        canDecide: props.canDecide,
        busy: props.busy,
        canSubmit: isIntakeAnswerProvided(draft),
        submitting,
        onSubmit: () =>
          submit(async () => {
            if (await onDecide([{ key: need.key, action: 'answer', value: draft }])) onDone(displayValue(need.key, draft, locale))
          }),
        unknown: {
          label: t('card.unknownAria', { label: need.label }),
          pending: skipping,
          onPress: () =>
            skip(async () => {
              if (await onDecide([{ key: need.key, action: 'unknown' }])) onDone(t('value.unknown'))
            }),
        },
        later: { label: t('card.laterAria', { label: need.label }), onPress: onPutOff },
      }}
      handIn={
        onFiles || unreadable ? (
          <div className="space-y-3">
            {unreadable}
            {onFiles && (
              <HandInRow
                where={documents}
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
      <NeedControl need={need} value={draft} onChange={setDraft} labelled={false} />
    </QuestionShell>
  )
}

export function RequestQuestion({
  request,
  ...props
}: RoundQuestionProps & { request: DocumentRequest }): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  const [drafts, setDrafts] = useState<Readonly<Record<string, ProjectPrimitiveValue>>>({})
  const [submitting, submit] = usePressed()
  const [skipping, skip] = usePressed()
  const { onDecide, onDone, onFiles, onPutOff } = props
  const needs = request.needs
  const draftOf = (need: Need): ProjectPrimitiveValue => drafts[need.key] ?? emptyDraft(need)
  const given = needs.filter((need) => isIntakeAnswerProvided(draftOf(need)))
  const sources = request.sources.map((source) => source.title).join(' · ')
  return (
    <QuestionShell
      testId={`document-request-${request.determinant}`}
      position={props.position}
      title={request.document}
      description={request.reason}
      meta={sources ? t('request.sources', { sources }) : undefined}
      footer={props.footer}
      after={props.after}
      actions={{
        canDecide: props.canDecide,
        busy: props.busy,
        canSubmit: given.length > 0,
        submitting,
        onSubmit: () =>
          submit(async () => {
            const ok = await onDecide(given.map((need) => ({ key: need.key, action: 'answer', value: draftOf(need) })))
            if (ok && given.length === needs.length) {
              onDone(given.map((need) => displayValue(need.key, draftOf(need), locale)).join(' · '))
            }
          }),
        unknown:
          needs.length === 0
            ? undefined
            : {
                label: t('request.unknownAria', { label: request.label }),
                pending: skipping,
                onPress: () =>
                  skip(async () => {
                    if (await onDecide(needs.map((need) => ({ key: need.key, action: 'unknown' })))) onDone(t('value.unknown'))
                  }),
              },
        later: { label: t('card.laterAria', { label: request.label }), onPress: onPutOff },
      }}
      handIn={
        onFiles && (
          <HandInRow
            where={request.document}
            label={request.label}
            onFiles={onFiles}
            onHandedIn={() => onDone(t('value.handedIn'))}
            disabled={!props.canDecide}
          />
        )
      }
    >
      {needs.length > 0 ? (
        <div className="space-y-5">
          {needs.map((need) => (
            <NeedControl
              key={need.key}
              need={need}
              value={draftOf(need)}
              onChange={(value) => setDrafts((previous) => ({ ...previous, [need.key]: value }))}
              labelled
            />
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">{t('request.documentOnly')}</p>
      )}
    </QuestionShell>
  )
}

interface ContradictionOption {
  id: string
  display: string
  evidence: readonly ProfileEvidence[]
  alternativeIndex?: number
}

function optionsOf(item: Suggestion, locale: Locale): ContradictionOption[] {
  return [
    { id: 'current', display: item.display, evidence: item.evidence },
    ...item.alternatives.map((alternative, alternativeIndex) => ({
      id: String(alternativeIndex),
      display: displayValue(item.key, alternative.value, locale),
      evidence: alternative.evidence,
      alternativeIndex,
    })),
  ]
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
      actions={{
        canDecide: props.canDecide,
        busy: props.busy,
        canSubmit: chosen !== undefined,
        submitting,
        onSubmit: () =>
          submit(async () => {
            if (!chosen) return
            const decision: IntakeDecision = {
              key: item.key,
              action: 'confirm',
              ...(chosen.alternativeIndex === undefined ? {} : { alternativeIndex: chosen.alternativeIndex }),
            }
            if (await onDecide([decision])) onDone(chosen.display)
          }),
        later: { label: t('card.laterAria', { label: item.label }), onPress: onPutOff },
      }}
    >
      <RadioGroup
        value={picked}
        onValueChange={setPicked}
        aria-label={t('contradiction.choose')}
        className="gap-2.5"
        disabled={!props.canDecide}
      >
        {options.map((option) => {
          const id = `${item.key}-${option.id}`
          return (
            <div
              key={option.id}
              className={cn(
                'border-border bg-background/40 flex min-h-12 items-start gap-3 rounded-surface border px-4 py-3',
                'transition-colors duration-quick ease-out motion-reduce:transition-none',
                picked === option.id && 'border-primary ring-primary ring-1'
              )}
            >
              <RadioGroupItem value={option.id} id={id} className="mt-1" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <label htmlFor={id} className="block cursor-pointer text-[15px] font-medium">
                  {option.display}
                  <span className="text-muted-foreground ml-2 text-xs font-normal">
                    {option.alternativeIndex === undefined ? t('contradiction.current') : t('contradiction.found')}
                  </span>
                </label>
                <EvidenceChips evidence={option.evidence} />
              </div>
            </div>
          )
        })}
      </RadioGroup>
    </QuestionShell>
  )
}

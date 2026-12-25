'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { hasElements, hasGaps } from '@/lib/bim/reading-summary'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import type { BimViewerElement } from '../lib/model-index'
import { judgedFindings, measuredValues, subjectFindings, topicName, type CheckFinding } from '../lib/check-stage'
import type { JudgedGroup } from '../lib/judgement'
import { NO_STAGE, type CheckStage } from '../hooks/use-model-check'
import { CheckWalk } from './check-walk'
import { JudgedRow, SubjectRow } from './ifc-compliance-rule'

export interface IfcCompliancePanelProps {
  rules: BimConfirmedReadings[] | null
  /** What ARCHOS judged in the answer the model was opened from. */
  judged?: readonly JudgedGroup[]
  elements?: readonly BimViewerElement[]
  isLoading: boolean
  error: string | null
  truncated?: boolean
  onRetry?: () => void
  /** The check is what stands beside the model now, so the model follows it. */
  shown?: boolean
  check?: CheckStage
  onAsk?: (() => void) | null
  confirmationsFailed: boolean
  onRetryConfirmations: () => void
  askHref: string | null
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  bcfHref: string | null
}

const NOTHING_JUDGED: readonly JudgedGroup[] = []
const NO_ELEMENTS: readonly BimViewerElement[] = []
const HEADING = 'text-sm font-medium text-muted-foreground'

export function IfcCompliancePanel({
  rules,
  judged = NOTHING_JUDGED,
  elements = NO_ELEMENTS,
  isLoading,
  error,
  truncated = false,
  onRetry,
  shown = true,
  check = NO_STAGE,
  onAsk = null,
  confirmationsFailed,
  onRetryConfirmations,
  askHref,
  onConfirm,
  onWithdraw,
  bcfHref,
}: IfcCompliancePanelProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const measured = (rules ?? []).filter(hasElements)
  const absent = (rules ?? []).filter((rule) => !hasElements(rule))
  const gaps = measured.filter(hasGaps).length
  const missing = t('compliance.walk.missing')

  const verdicts = useMemo(
    () => judgedFindings(judged, new Map(elements.map((element) => [element.globalId, element])), measuredValues(rules ?? [])),
    [judged, elements, rules],
  )
  const findingsOf = (topic: string | null): readonly CheckFinding[] => {
    const subject = measured.find(({ ruleId }) => ruleId === topic)
    return subject ? subjectFindings(subject, missing) : verdicts.filter((finding) => finding.topic === topic)
  }

  const [wanted, setWanted] = useState<string | null | undefined>(undefined)
  const openTopic = wanted === undefined ? (judged[0]?.id ?? measured[0]?.ruleId ?? null) : wanted
  const turnTo = (topic: string | null, globalId: string | null = null): void => {
    setWanted(topic)
    check.show(findingsOf(topic), globalId)
  }

  const firstLook = useRef(() => {})
  firstLook.current = () => check.show(findingsOf(openTopic), null)
  const ready = shown && (rules !== null || error !== null) && (judged.length === 0 || elements.length > 0)
  useEffect(() => {
    if (ready) firstLook.current()
  }, [ready])

  const [judgedBefore, setJudgedBefore] = useState(judged)
  if (judgedBefore !== judged) {
    setJudgedBefore(judged)
    setWanted(undefined)
  }
  useEffect(() => {
    if (ready && judged.length > 0) firstLook.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the model turns to a judgement when it arrives; after that a person turns it
  }, [judged])

  const walked = verdicts.filter(({ status }) => status !== 'pass')

  return (
    <section aria-labelledby="bim-compliance-heading" className="flex min-h-0 flex-1 flex-col">
      <h2 id="bim-compliance-heading" className="sr-only">
        {t('compliance.title')}
      </h2>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
        {judged.length > 0 && (
          <div>
            <h3 className={`${HEADING} flex min-h-9 items-center`}>{t('compliance.judged')}</h3>
            <ul className="divide-y border-y" data-testid="model-check-judged">
              {judged.map((group) => (
                <JudgedRow
                  key={group.id}
                  group={group}
                  open={group.id === openTopic}
                  onOpenChange={(next) => turnTo(next ? group.id : null)}
                  findings={verdicts.filter(({ topic }) => topic === group.id)}
                  check={check}
                  onChoose={(globalId) => turnTo(group.id, globalId)}
                />
              ))}
            </ul>
          </div>
        )}

        <div className="flex min-h-9 items-center justify-between gap-3">
          <h3 className={HEADING}>{t('compliance.measured')}</h3>
          {bcfHref && gaps > 0 && (
            <Button asChild variant="secondary" size="sm" data-attr="model-check-export-bcf">
              {/* `download` without a value: the response names the file, since only it knows the revision. */}
              <a href={bcfHref} download title={t('compliance.export.hint')} aria-label={gaps === 1 ? t('compliance.export.actionOne') : t('compliance.export.action', { count: gaps })}>
                <Download className="size-3.5" aria-hidden="true" />
                BCF
              </a>
            </Button>
          )}
        </div>

        {isLoading && <Spinner className="size-4" />}
        {error && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-destructive text-sm">{t('compliance.failed')}</p>
            {onRetry && (
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onRetry}>
                {t('loadFailed.action')}
              </Button>
            )}
          </div>
        )}

        {truncated && (
          <p className="flex items-start gap-2 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('compliance.truncatedModel')}</span>
          </p>
        )}

        {confirmationsFailed && (
          <p className="bg-warning-subtle text-warning flex flex-wrap items-center gap-2 rounded-md p-2 text-xs">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('compliance.confirmed.readFailed')}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              data-attr="model-check-confirmations-retry"
              onClick={onRetryConfirmations}
            >
              {t('loadFailed.action')}
            </Button>
          </p>
        )}

        {measured.length > 0 && (
          <ul className="divide-y border-y" data-testid="model-check-measured">
            {measured.map((subject) => (
              <SubjectRow
                key={subject.ruleId}
                subject={subject}
                open={subject.ruleId === openTopic}
                onOpenChange={(next) => turnTo(next ? subject.ruleId : null)}
                check={check}
                onChoose={(globalId) => turnTo(subject.ruleId, globalId)}
                onConfirm={confirmationsFailed ? undefined : onConfirm}
                onWithdraw={onWithdraw}
              />
            ))}
          </ul>
        )}
        {rules && (
          <div className="space-y-1 text-xs text-muted-foreground">
            {absent.length > 0 && <p>{t('compliance.absent', { subjects: absent.map(({ titleDe }) => topicName(titleDe).subject).join(', ') })}</p>}
            <p>{t('compliance.description')}</p>
          </div>
        )}
      </div>
      <CheckWalk
        findings={walked}
        check={check}
        onGo={(finding) => turnTo(finding.topic, finding.globalId)}
        onAsk={onAsk}
        askHref={rules && measured.length > 0 ? askHref : null}
      />
    </section>
  )
}

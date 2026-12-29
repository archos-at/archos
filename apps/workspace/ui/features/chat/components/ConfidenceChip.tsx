'use client'

import { type FC, type ReactNode, useState } from 'react'
import { Gauge } from 'lucide-react'
import { Chip } from '@/components/ui/chip'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import {
  checksCitationsOnly,
  findingKind,
  isDoubt,
  levelStands,
  type ConfidenceCheck,
  type ConfidenceFinding,
} from '@/lib/conversations/confidence-check'
import { namesAPlace } from '../lib/finding-source'
import type { AnswerConfidenceCappedReason } from '@/lib/conversations/message-provenance'

export type AnswerConfidence = 'low' | 'medium' | 'high'

const CAPPED_REASON_KEYS: Record<AnswerConfidenceCappedReason, string> = {
  ungrounded: 'ungrounded',
  quote_unverified: 'quoteUnverified',
  law_unsettled: 'lawUnsettled',
  open_point: 'openPoint',
  normative_claim_uncited: 'normativeClaimUncited',
  measurement_only: 'measurementOnly',
  citation_fallback: 'citationFallback',
}

interface ConfidenceChipProps {
  confidence: AnswerConfidence | null | undefined
  cappedReason?: AnswerConfidenceCappedReason
  reason?: string
  version?: 1 | 2
  check?: ConfidenceCheck
  pending?: boolean
}

export const ConfidenceChip: FC<ConfidenceChipProps> = ({
  confidence,
  cappedReason,
  reason,
  version,
  check,
  pending,
}) => {
  const t = useTranslations(chatCopy)
  const waiting = Boolean(pending && !check)
  const [waited, setWaited] = useState(waiting)
  if (waiting && !waited) setWaited(true)

  const chip = ((): ReactNode => {
    if (waiting) {
      return (
        <GaugeChip label={t('confidence.checked.pending')} testId="confidence-check-pending" busy>
          {t('confidence.checked.pendingTooltip')}
        </GaugeChip>
      )
    }
    if (check?.status === 'unavailable') {
      return (
        <GaugeChip label={t('confidence.checked.unavailable')} testId="confidence-check-unavailable" attr="confidence-check-unavailable">
          {t('confidence.checked.unavailableTooltip')}
        </GaugeChip>
      )
    }
    if (!levelStands(check, cappedReason)) {
      return (
        <GaugeChip label={t('confidence.againstRead.notChecked')} testId="confidence-not-checked" attr="confidence-not-checked">
          {t('confidence.againstRead.notCheckedTooltip')}
        </GaugeChip>
      )
    }
    if (confidence !== 'low' && confidence !== 'medium' && confidence !== 'high') {
      return null
    }
    if (check?.status === 'judged' && checksCitationsOnly(check)) {
      return <AgainstReadChip confidence={confidence} check={check} cappedReason={cappedReason} />
    }
    if (check?.status === 'judged') {
      return <CheckedChip confidence={confidence} cappedReason={cappedReason} />
    }

    const byClaim = version === 2
    const cappedReasonText = cappedReason
      ? t(
          `${byClaim ? 'confidence.byClaim.cappedReasons' : 'confidence.cappedReasons'}.${CAPPED_REASON_KEYS[cappedReason]}`
        )
      : undefined
    const displayReason = reason?.trim() ? reason : undefined

    return (
      <LevelChip
        confidence={confidence}
        ariaLabel={t('confidence.ariaLabel', { level: t(`confidence.levels.${confidence}`) })}
      >
        <span className="block">
          {t(
            `${byClaim ? 'confidence.byClaim.levelMeanings' : 'confidence.levelMeanings'}.${confidence}`
          )}
        </span>
        {displayReason ? (
          <span className="mt-1 block">
            <span className="font-medium">
              {t(cappedReason ? 'confidence.reasonLabelBeforeCap' : 'confidence.reasonLabel')}:
            </span>{' '}
            {displayReason}
          </span>
        ) : null}
        <span className="mt-1 block">
          {t(byClaim ? 'confidence.byClaim.tooltip' : 'confidence.tooltip')}
        </span>
        {cappedReasonText ? <span className="mt-1 block">{cappedReasonText}</span> : null}
      </LevelChip>
    )
  })()

  if (!waited || chip === null) return chip
  return <span className={cn('inline-flex', !waiting && 'animate-text-lands')}>{chip}</span>
}

const CappedNote: FC<{ cappedReason: AnswerConfidenceCappedReason | null | undefined }> = ({
  cappedReason,
}) => {
  const t = useTranslations(chatCopy)
  return cappedReason === 'quote_unverified' ||
    cappedReason === 'law_unsettled' ||
    cappedReason === 'open_point' ? (
    <span className="mt-1 block">
      {t(`confidence.checked.${CAPPED_REASON_KEYS[cappedReason]}`)}
    </span>
  ) : null
}

const LevelChip: FC<{ confidence: AnswerConfidence; ariaLabel: string; children: ReactNode }> = ({
  confidence,
  ariaLabel,
  children,
}) => {
  const t = useTranslations(chatCopy)
  return (
    <GaugeChip
      label={t('confidence.label', { level: t(`confidence.levels.${confidence}`) })}
      variant={confidence === 'low' ? 'warning' : 'muted'}
      ariaLabel={ariaLabel}
    >
      {children}
    </GaugeChip>
  )
}

const GaugeChip: FC<{
  label: string
  variant?: 'warning' | 'muted'
  ariaLabel?: string
  testId?: string
  attr?: string
  busy?: boolean
  children: ReactNode
}> = ({ label, variant = 'muted', ariaLabel, testId, attr, busy, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Chip asChild variant={variant} size="sm" interactive aria-label={ariaLabel}>
        <button type="button" data-attr={attr} data-testid={testId} aria-busy={busy}>
          <Gauge aria-hidden="true" />
          {label}
        </button>
      </Chip>
    </TooltipTrigger>
    <TooltipContent className="max-w-xs text-pretty">{children}</TooltipContent>
  </Tooltip>
)

const FindingList: FC<{ label: string; findings: ConfidenceFinding[]; testId: string }> = ({
  label,
  findings,
  testId,
}) => {
  const t = useTranslations(chatCopy)
  if (findings.length === 0) return null
  return (
    <span className="mt-2 block" data-testid={testId}>
      <span className="text-background/70 block">{label}</span>
      {findings.map((finding) => (
        <span key={`${finding.problem}-${finding.statement}`} className="mt-1.5 block">
          <span className="block">„{finding.statement}“</span>
          <span className="block font-normal">
            {t(`confidence.againstRead.problems.${findingKind(finding)}`)}
            {finding.reason ? `: ${finding.reason}` : null}
          </span>
          {namesAPlace(finding.source) ? (
            <span className="text-background/70 block font-normal">
              {t('confidence.againstRead.checkedAgainst', { source: finding.source })}
            </span>
          ) : null}
        </span>
      ))}
    </span>
  )
}

const AgainstReadChip: FC<{
  confidence: AnswerConfidence
  check: ConfidenceCheck
  cappedReason: AnswerConfidenceCappedReason | null | undefined
}> = ({ confidence, check, cappedReason }) => {
  const t = useTranslations(chatCopy)
  const sources = check.sourcesChecked ?? 0
  return (
    <LevelChip
      confidence={confidence}
      ariaLabel={t('confidence.againstRead.ariaLabel', { level: t(`confidence.levels.${confidence}`) })}
    >
      <span className="block">{t(`confidence.againstRead.levelMeanings.${confidence}`)}</span>
      <CappedNote cappedReason={cappedReason} />
      <FindingList
        label={t('confidence.againstRead.findingsLabel')}
        findings={check.findings.filter(isDoubt)}
        testId="confidence-check-findings"
      />
      <FindingList
        label={t('confidence.againstRead.notesLabel')}
        findings={check.findings.filter((finding) => !isDoubt(finding))}
        testId="confidence-check-notes"
      />
      <span className="text-background/70 mt-2 block font-normal">
        <span data-testid="confidence-check-scope">
          {sources > 0
            ? t('confidence.againstRead.sourcesChecked', { count: sources })
            : t('confidence.againstRead.noSource')}
        </span>{' '}
        {t('confidence.againstRead.tooltip')}
      </span>
    </LevelChip>
  )
}

const CheckedChip: FC<{
  confidence: AnswerConfidence
  cappedReason: AnswerConfidenceCappedReason | null | undefined
}> = ({ confidence, cappedReason }) => {
  const t = useTranslations(chatCopy)
  const levelLabel = t(`confidence.levels.${confidence}`)
  return (
    <LevelChip
      confidence={confidence}
      ariaLabel={t('confidence.checked.ariaLabel', { level: levelLabel })}
    >
      <span className="block">{t(`confidence.checked.levelMeanings.${confidence}`)}</span>
      <span className="mt-1 block">{t('confidence.checked.tooltip')}</span>
      <CappedNote cappedReason={cappedReason} />
    </LevelChip>
  )
}

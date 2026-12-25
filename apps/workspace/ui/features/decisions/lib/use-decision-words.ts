'use client'

import { useCallback, useMemo } from 'react'
import { useHydrated } from '@/hooks/use-hydrated'
import { useLocale, useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { formatCalendarDay, formatDate, officeDay } from '@/lib/format'
import type { DecisionView, LinkedDecision } from '@/lib/project-decisions/wire'
import { successors } from './log'

export interface DecisionWords {
  day: (iso: string) => string
  /** Who decided and when, in one sentence. */
  decided: (decision: DecisionView) => string
  /** Everything about where a decision comes from that is not said by its own words, one sentence each. */
  told: (decision: DecisionView) => string[]
  /** What it takes the place of. */
  replaces: (decision: DecisionView) => string[]
}

const DECIDED = { byOn: 'told.decidedByOn', by: 'told.decidedBy', on: 'told.decidedOn', unknown: 'told.decidedUnknown' } as const

export function useDecisionWords(): DecisionWords {
  const t = useTranslations(decisionsCopy)
  const { locale } = useLocale()
  const hydrated = useHydrated()
  const day = useCallback(
    (iso: string) => (hydrated ? formatDate(iso, locale) : formatCalendarDay(officeDay(new Date(iso)), locale)),
    [hydrated, locale]
  )
  return useMemo(() => {
    const someone = t('told.someone')
    const decided = ({ decidedByName, decidedOn, basis }: DecisionView): string => {
      const shape = decidedByName ? (decidedOn ? 'byOn' : 'by') : decidedOn ? 'on' : 'unknown'
      const clause = t(DECIDED[shape], { name: decidedByName ?? '', date: decidedOn ? formatCalendarDay(decidedOn, locale) : '' })
      return basis ? t(`told.${basis}`, { clause }) : t('told.sentence', { clause })
    }
    const recorded = ({ byAgent, createdByName, createdAt }: DecisionView): string =>
      byAgent ? t('told.recordedByAgent', { date: day(createdAt) }) : t('told.recordedBy', { name: createdByName ?? someone, date: day(createdAt) })
    const waits = ({ waitsForMe, askedName }: DecisionView): string => {
      if (waitsForMe) return t('told.waitsForYou')
      return askedName ? t('told.waitsFor', { name: askedName }) : t('told.waitsForNobody')
    }
    const replaces = (decision: DecisionView): string[] =>
      decision.replaces.map((link) => {
        if (link.statement === null) return t('told.replacesInternal')
        return link.onlyFor === null ? t('told.replaces', { statement: link.statement }) : t('told.replacesPart', { statement: link.statement, part: link.onlyFor })
      })
    const replacedBy = (link: LinkedDecision): string => (link.statement === null ? t('told.replacedByInternal') : t('told.replacedBy', { statement: link.statement }))
    const told = (decision: DecisionView): string[] => {
      const reason = decision.reason ? [decision.reason] : []
      if (decision.standing === 'open') return [t('told.asked', { name: decision.createdByName ?? someone, date: day(decision.createdAt) }), ...reason]
      const wroteItself = !decision.byAgent && decision.createdByName === decision.decidedByName
      const recorder = wroteItself ? (decision.decidedOn ? [] : [t('told.recordedOn', { date: day(decision.createdAt) })]) : [recorded(decision)]
      const lines = [decided(decision), ...reason, ...recorder]
      if (decision.standing === 'unconfirmed') return [...lines, waits(decision)]
      if (decision.standing === 'not_decided') return [...lines, t('told.denied')]
      const confirmed = decision.confirmedByName && decision.confirmedByName !== decision.decidedByName ? [t('told.confirmedBy', { name: decision.confirmedByName })] : []
      return [...lines, ...confirmed, ...successors(decision).map(replacedBy)]
    }
    return { day, decided, told, replaces }
  }, [t, day, locale])
}

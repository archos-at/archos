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
  /** Who, when and why. Who wrote it down and who confirmed it stands in the history. */
  told: (decision: DecisionView) => string[]
  /** What somebody needs to know before they say that it is right. */
  asked: (decision: DecisionView) => string[]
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
    const decided = ({ decidedByName, decidedOn, basis }: DecisionView, writtenOn: string | null = null): string => {
      const shape = decidedByName ? (decidedOn ? 'byOn' : 'by') : decidedOn ? 'on' : 'unknown'
      const clause = t(DECIDED[shape], { name: decidedByName ?? '', date: decidedOn ? formatCalendarDay(decidedOn, locale) : '' })
      const further = [basis && t(`fields.${basis}`), !decidedOn && writtenOn && t('told.writtenOn', { date: day(writtenOn) })].filter(Boolean)
      return `${[clause, ...further].join(', ')}.`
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
      const lines = [decided(decision, decision.createdAt), ...reason]
      if (decision.standing === 'unconfirmed') return [...lines, waits(decision)]
      if (decision.standing === 'not_decided') return [...lines, t('told.denied')]
      return [...lines, ...successors(decision).map(replacedBy)]
    }
    const asked = (decision: DecisionView): string[] => [decided(decision), ...(decision.reason ? [decision.reason] : []), recorded(decision)]
    return { day, told, asked, replaces }
  }, [t, day, locale])
}

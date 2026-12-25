'use client'

import { useCallback, useMemo } from 'react'
import { useHydrated } from '@/hooks/use-hydrated'
import { useLocale, useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { formatCalendarDay, formatDate, officeDay } from '@/lib/format'
import type { DecisionSourceView, DecisionView, LinkedDecision } from '@/lib/project-decisions/wire'
import { successors } from './log'

export interface DecisionWords {
  day: (iso: string) => string
  calendarDay: (day: string) => string
  /** Who, when and why. Who wrote it down and who confirmed it stands in the history. */
  told: (decision: DecisionView) => string[]
  /** What somebody needs to know before they say that it is right. */
  asked: (decision: DecisionView) => string[]
  /** Who else reads an internal one, and in which words. */
  readBy: (decision: DecisionView) => string[]
  replaces: (decision: DecisionView) => string[]
  standsNow: (source: DecisionSourceView) => string[]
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
    const decided = ({ decidedByUserId, decidedByName, decidedOn, basis }: DecisionView, writtenOn: string | null = null): string => {
      const shape = decidedByName ? (decidedOn ? 'byOn' : 'by') : decidedOn ? 'on' : 'unknown'
      const clause = t(DECIDED[shape], { name: decidedByName ?? '', date: decidedOn ? formatCalendarDay(decidedOn, locale) : '' })
      const unproven = decidedByName !== null && decidedByUserId === null && basis === null
      const further = [basis && t(`fields.${basis}`), unproven && t('told.basisUnsaid'), !decidedOn && writtenOn && t('told.writtenOn', { date: day(writtenOn) })].filter(Boolean)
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
      if (decision.standing === 'open') return [decision.byAgent ? recorded(decision) : t('told.asked', { name: decision.createdByName ?? someone, date: day(decision.createdAt) }), ...reason]
      if (decision.standing === 'not_decided') return [...(decision.decidedByName ? [t('told.claimed', { name: decision.decidedByName })] : []), t('told.denied')]
      const lines = [decided(decision, decision.createdAt), ...reason]
      if (decision.standing === 'unconfirmed') return [...lines, waits(decision)]
      const hidden = decision.standing === 'confirmed' && decision.replacedBy.some(({ statement, confirmed }) => statement === null && confirmed)
      return [...lines, ...(hidden ? [t('told.partInternal')] : []), ...successors(decision).map(replacedBy)]
    }
    const found = ({ label, quote, documentName }: DecisionView['sources'][number]): string[] => {
      const place = label ?? documentName
      if (quote) return [place ? t('told.quoteFrom', { quote, place }) : t('told.quote', { quote })]
      return label ? [t('told.saidIn', { place: label })] : []
    }
    const asked = (decision: DecisionView): string[] => [decided(decision), ...(decision.reason ? [decision.reason] : []), ...decision.sources.flatMap(found), recorded(decision)]
    const readBy = ({ internal, teamStatement, sources }: DecisionView): string[] => {
      if (!internal) return []
      if (teamStatement) return [t('told.teamReads', { statement: teamStatement })]
      return [t(sources.some(({ state }) => state !== null) ? 'told.internalByFolder' : 'told.internal')]
    }
    const standsNow = ({ state, kind, changedAt, later }: DecisionSourceView): string[] => [
      ...(state === 'changed' && changedAt ? [t(kind === 'page' ? 'attach.pageChanged' : 'attach.fileChanged', { date: day(changedAt) })] : []),
      ...(state === 'in-bin' ? [t('attach.inBin')] : []),
      ...(state === 'deleted' ? [t('attach.deleted')] : []),
      ...(later ? [t('attach.later')] : []),
    ]
    return { day, calendarDay: (on) => formatCalendarDay(on, locale), told, asked, readBy, replaces, standsNow }
  }, [t, day, locale])
}

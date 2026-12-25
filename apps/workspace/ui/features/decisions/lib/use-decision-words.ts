'use client'

import { useCallback, useMemo } from 'react'
import { useHydrated } from '@/hooks/use-hydrated'
import { useLocale, useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { formatCalendarDay, formatDate, officeDay } from '@/lib/format'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/view'

export interface DecisionWords {
  day: (iso: string) => string
  calendarDay: (day: string) => string
  /** Who, when and why. Who wrote it down and who confirmed it stands in the history. */
  told: (decision: DecisionView) => string[]
  /** What somebody needs to know before they say that it is right. */
  asked: (decision: DecisionView) => string[]
  readBy: (decision: DecisionView) => string[]
  over: (decision: DecisionView) => string[]
  /** With what is known of the log, also who had decided what gives way. */
  replaces: (decision: DecisionView, log?: readonly DecisionView[]) => string[]
  listed: (names: readonly string[]) => string
  standsNow: (source: DecisionSourceView) => string | null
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
    const decided = ({ decidedByName, decidedOn }: DecisionView, writtenOn: string | null = null): string => {
      const shape = decidedByName ? (decidedOn ? 'byOn' : 'by') : decidedOn ? 'on' : 'unknown'
      const clause = t(DECIDED[shape], { name: decidedByName ?? '', date: decidedOn ? formatCalendarDay(decidedOn, locale) : '' })
      return !decidedOn && writtenOn ? `${clause}, ${t('told.writtenOn', { date: day(writtenOn) })}.` : `${clause}.`
    }
    const unproven = ({ withoutProof }: DecisionView): string[] => (withoutProof ? [t('told.withoutProof')] : [])
    const recorded = ({ byAgent, createdByName, createdAt }: DecisionView): string =>
      byAgent ? t('told.recordedByAgent', { date: day(createdAt) }) : t('told.recordedBy', { name: createdByName ?? someone, date: day(createdAt) })
    const waits = ({ waitsForMe, askedName, createdByName, returnedAt, remindedAt, promisedFor }: DecisionView): string => {
      if (returnedAt) return t(waitsForMe ? 'told.returnedToYou' : 'told.returned', { name: askedName ?? someone, writer: createdByName ?? someone, date: day(returnedAt) })
      if (waitsForMe) return t('told.waitsForYou')
      if (!askedName) return t('told.waitsForNobody')
      if (promisedFor) return t('told.promised', { name: askedName, date: day(promisedFor) })
      return remindedAt ? t('told.reminded', { name: askedName, date: day(remindedAt) }) : t('told.waitsFor', { name: askedName })
    }
    const claims = ({ standing, askedUserId, decidedByUserId }: DecisionView): boolean => standing === 'unconfirmed' && askedUserId !== null && askedUserId === decidedByUserId
    const claimed = ({ waitsForMe, decidedByName, decidedOn, byAgent, createdByName, createdAt }: DecisionView): string => {
      const said = waitsForMe ? (decidedOn ? 'told.youDecidedOn' : 'told.youDecided') : decidedOn ? 'told.theyDecidedOn' : 'told.theyDecided'
      const what = t(said, { name: decidedByName ?? someone, on: decidedOn ? formatCalendarDay(decidedOn, locale) : '' })
      return byAgent ? t('told.agentWrote', { what, date: day(createdAt) }) : t('told.wrote', { writer: createdByName ?? someone, what, date: day(createdAt) })
    }
    const replaces = (decision: DecisionView, log: readonly DecisionView[] = []): string[] =>
      decision.replaces.filter(({ confirmed }) => confirmed).map(({ decisionId, statement }) => {
        if (statement === null) return t('told.replacesInternal')
        const name = log.find(({ id }) => id === decisionId)?.decidedByName
        return name ? t('told.replacesOf', { statement, name }) : t('told.replaces', { statement })
      })
    const found = ({ label, quote, documentName }: DecisionView['sources'][number]): string[] => {
      const place = label ?? documentName
      if (quote) return [place ? t('told.quoteFrom', { quote, place }) : t('told.quote', { quote })]
      return label ? [t('told.saidIn', { place: label })] : []
    }
    const over = ({ saidOver, waitsForMe }: DecisionView): string[] => {
      if (!saidOver) return []
      const said = t('told.saidOver', { name: saidOver.byName ?? someone, date: day(saidOver.at) })
      const waitsNow = waitsForMe ? t('told.waitsForYou') : saidOver.askedName ? t('told.waitsFor', { name: saidOver.askedName }) : t('told.waitsForLead')
      return [said, ...(saidOver.note ? [t('told.note', { note: saidOver.note })] : []), waitsNow]
    }
    const told = (decision: DecisionView): string[] => {
      const reason = decision.reason ? [decision.reason] : []
      if (decision.standing === 'open') return [decision.byAgent ? recorded(decision) : t('told.asked', { name: decision.createdByName ?? someone, date: day(decision.createdAt) }), ...reason]
      if (decision.standing === 'not_decided') return [...(decision.decidedByName ? [t('told.claimed', { name: decision.decidedByName })] : []), t('told.denied')]
      const { question, questionByName, questionAt } = decision
      const answers = question && questionAt ? [t('told.answers', { question, name: questionByName ?? someone, date: day(questionAt) })] : []
      const from = decision.sources.flatMap(found)
      if (claims(decision)) return [claimed(decision), ...unproven(decision), ...reason, ...from, ...answers, waits(decision)]
      const lines = [decided(decision, decision.createdAt), ...unproven(decision), ...reason, ...from, ...answers]
      if (decision.standing === 'unconfirmed') return [...lines, waits(decision)]
      return [...lines, ...over(decision)]
    }
    const asked = (decision: DecisionView): string[] => {
      const rest = [...unproven(decision), ...(decision.reason ? [decision.reason] : []), ...decision.sources.flatMap(found)]
      return claims(decision) ? [claimed(decision), ...rest] : [decided(decision), ...rest, recorded(decision)]
    }
    const listed = (names: readonly string[]): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
    const readBy = ({ readByNames: names }: DecisionView): string[] =>
      names && names.length > 0 ? [t('told.internal', { count: names.length, names: listed(names) })] : []
    const standsNow = ({ state, changedAt, addedByName }: DecisionSourceView): string | null => {
      const askWhom = addedByName ? t('attach.addedBy', { name: addedByName }) : null
      if (state === 'changed' && changedAt) return t('attach.changed', { date: day(changedAt) })
      if (state === 'in-bin') return t('attach.inBin')
      if (state === 'no-access') return askWhom
      return state === 'deleted' ? [t('attach.deleted'), askWhom].filter((part) => part !== null).join(', ') : null
    }
    return { day, calendarDay: (on) => formatCalendarDay(on, locale), told, asked, readBy, over, replaces, listed, standsNow }
  }, [t, day, locale])
}

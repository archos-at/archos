'use client'

import type { JSX } from 'react'
import { AlertTriangle } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import type { ChangeOnCard } from '../lib/change-decision'
import { deviationsOf, type FoundRow } from '../lib/deviations'
import { withUnitsBeside } from '../lib/values'

const NAMED = 3

/** What went otherwise than agreed, before anything that went as planned. */
export function ChangeDeviations({ change }: { change: ChangeOnCard }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { notDone, readsDifferently, notConfirmed, unnamed, unannounced } = deviationsOf(change)
  const named = notDone.flatMap((note) => note ?? [])
  const missed = change.outcome?.missed ?? []
  const which = (rows: readonly FoundRow[]): string => whichOf(rows, words, (count) => t('plan.moreNamed', { count }))
  const told = (rows: readonly FoundRow[]): string => {
    const [{ field, before, after, found }] = rows
    const value = words.pair(found ?? before, after, field)
    return found === null || found === undefined
      ? [which(rows), [field && words.field(field), value.after].filter(Boolean).join(': ')].filter(Boolean).join(', ')
      : t('change.reads', { which: which(rows), field: words.field(field ?? ''), found: value.before || String(found), after: value.after })
  }
  const unplanned = (rows: readonly FoundRow[]): string => {
    const [{ action, field, before, after }] = rows
    if (action === 'create' || action === 'delete') return t(`change.unannounced.${action}`, { which: which(rows) })
    if (!field) return which(rows)
    const value = words.pair(before, after, field)
    const went = value.before ? `${value.before} → ${value.after}` : value.after
    return `${which(rows)}, ${[words.field(field), went].filter(Boolean).join(': ')}`
  }
  return (
    <div className="flex flex-col gap-2 empty:hidden" data-testid="cad-deviations">
      {missed.length > 0 && (
        named.length < notDone.length ? (
          <FactLine icon={AlertTriangle} tone="warning" testId="cad-not-done">
            {t('change.notDoneCount', { count: new Set(missed.map(({ guid }, at) => guid ?? at)).size })}
          </FactLine>
        ) : named.length === 1 ? (
          <FactLine icon={AlertTriangle} tone="warning" testId="cad-not-done">
            {t('change.notDone', { what: named[0] })}
          </FactLine>
        ) : (
          <Group lead={t('change.notDoneHead')} told={named} testId="cad-not-done" />
        )
      )}
      <Group lead={t('change.readsHead')} told={readsDifferently.map(told)} testId="cad-reads-differently" />
      <Group lead={t('change.notConfirmedHead')} told={notConfirmed.map(told)} testId="cad-not-confirmed" />
      {unnamed > 0 && (
        <FactLine icon={AlertTriangle} tone="warning">
          {t('change.unverified', { count: unnamed })}
        </FactLine>
      )}
      <Group lead={t('change.unannounced.head')} told={unannounced.map(unplanned)} testId="cad-also-changed" />
    </div>
  )
}

function whichOf(rows: readonly FoundRow[], words: ElementWords, more: (count: number) => string): string {
  const [{ type, elementId }] = rows
  const of = new Map(rows.map((row) => [row.guid ?? row, row.elementId]))
  if (of.size === 1) return [words.place(type, null), elementId].filter(Boolean).join(' ')
  const names = [...of.values()].flatMap((name) => name ?? [])
  const shown = names.length === NAMED + 1 ? names : names.slice(0, NAMED)
  const rest = of.size - shown.length
  const listed = [shown.join(', '), shown.length > 0 && rest > 0 && more(rest)].filter(Boolean).join(' ')
  return listed ? `${words.count(type, of.size)} (${listed})` : words.count(type, of.size)
}

function Group({ lead, told, testId }: { lead: string; told: readonly string[]; testId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (told.length === 0) return null
  const shown = told.length === NAMED + 1 ? told : told.slice(0, NAMED)
  const more = told.length - shown.length
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <FactLine icon={AlertTriangle} tone="warning">
        {lead}
      </FactLine>
      <ul className="flex flex-col gap-0.5 pl-5 text-sm">
        {shown.map((one) => (
          <li key={one} className="text-pretty [overflow-wrap:anywhere]">
            {withUnitsBeside(one)}
          </li>
        ))}
        {more > 0 && <li className="text-muted-foreground">{t('plan.moreNamed', { count: more })}</li>}
      </ul>
    </div>
  )
}

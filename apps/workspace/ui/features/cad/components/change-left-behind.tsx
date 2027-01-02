'use client'

import type { JSX } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { FactLine } from '@/components/ui/fact-line'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { guidKey } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { useElementWords } from '../hooks/use-element-words'
import type { ChangeOnCard } from '../lib/change-decision'
import type { AskAgent } from './change-body'
import { LeaveOutNamed } from './change-report'

const NAMED_AT_MOST = 4

interface LeftBehindProps {
  change: ChangeOnCard
  rows: readonly CadChangeRow[]
  selection?: ChangeSelection
  onAsk?: AskAgent
}

/** What the elements keep although it does not go with what they get. Which of the two is right, only a person knows. */
export function LeftBehind({ change, rows, selection, onAsk }: LeftBehindProps): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useElementWords()
  const names = new Map(rows.flatMap(({ guid, elementId }) => (guid ? [[guidKey(guid), elementId ?? t('table.noId')] as const] : [])))
  const found = (change.picture?.leftBehind ?? []).flatMap((one) => {
    const guids = one.guids.filter((guid) => names.has(guidKey(guid)))
    return guids.length > 0 ? [{ ...one, guids }] : []
  })
  const named = [...new Set((change.picture?.leftBehind ?? []).flatMap(({ guids }) => guids))]
  const namesOf = (guids: readonly string[]): string => {
    const all = guids.flatMap((guid) => names.get(guidKey(guid)) ?? [])
    const more = all.length - NAMED_AT_MOST
    return more > 1 ? `${all.slice(0, NAMED_AT_MOST).join(', ')} ${t('plan.moreNamed', { count: more })}` : new Intl.ListFormat(locale).format(all)
  }
  if (named.length === 0) return null
  const wanted = found.map(({ property, guids, othersHave }) => t('change.leftBehindAskOne', { names: namesOf(guids), field: words.field(property), value: othersHave ?? t('table.empty') }))
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5" data-testid="cad-left-behind">
      {found.map(({ property, has, guids, othersHave, othersWithIt, others, nowLike }) => (
        <FactLine key={`${property}:${has}:${nowLike}`} icon={AlertTriangle} tone="warning">
          {t('change.leftBehind', { names: namesOf(guids), field: words.field(property), has: has ?? t('table.empty'), othersHave: othersHave ?? t('table.empty'), with: othersWithIt, others, like: nowLike })}
        </FactLine>
      ))}
      <div className="ml-4 flex flex-wrap items-center gap-x-1">
        {onAsk && found.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className={cn(WRAPPING_LABEL.sm, 'px-2')} onClick={() => onAsk(t('change.leftBehindAsk', { what: wanted.join('; ') }))} data-attr="cad-change-take-along">
            {t('change.leftBehindTake', { count: found.length })}
          </Button>
        )}
        {selection && <LeaveOutNamed named={named} rows={change.changes} selection={selection} className="px-2" />}
      </div>
    </div>
  )
}

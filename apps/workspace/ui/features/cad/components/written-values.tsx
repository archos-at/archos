'use client'

import type { JSX } from 'react'
import { PencilLine } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useElementWords, type WrittenField } from '../hooks/use-element-words'
import { keptTogether } from '../lib/values'

/** Each field the change writes, with the value it gets beside its name and what stood there. */
export function WrittenValues({ rows, total }: { rows: readonly CadChangeRow[]; total: number }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  return (
    <div className="arrives flex min-w-0 items-start gap-1.5 text-xs leading-snug" data-testid="cad-written-fields">
      <PencilLine className="text-muted-foreground mt-px size-3.5 shrink-0" aria-hidden />
      <dl className="flex min-w-0 grow flex-col gap-1.5" aria-label={t('change.written')}>
        {words.written(rows, total).map((field) => (
          <Written key={field.name} field={field} />
        ))}
      </dl>
    </div>
  )
}

function Written({ field: { name, some, becomes, steps, more } }: { field: WrittenField }): JSX.Element {
  const t = useTranslations(cadCopy)
  const isOne = steps.length === 1
  const hadBefore = (had: WrittenField['steps']): string =>
    keptTogether(had.map(({ said, shown }) => [shown && t('change.times', { count: shown }), said.before].filter(Boolean).join(' ')).join(', '))
  return (
    <div className={ROW}>
      <dt className={cn(OLD, becomes === null && 'basis-full')}>
        {name}
        {some && ` ${t('change.ofAll', some)}`}
      </dt>
      {becomes !== null && <dd className={NEW}>{isOne ? went(steps[0].said) : keptTogether(becomes)}</dd>}
      {becomes !== null && !isOne && <dd className={cn(OLD, 'basis-full')}>{[`${t('change.was')} ${hadBefore(steps)}`, more].filter(Boolean).join(', ')}</dd>}
      {becomes === null && steps.length > 0 && (
        <dd className="basis-full">
          <ul className="flex flex-col gap-0.5">
            {byWhatItBecomes(steps).map(([after, had]) => (
              <li key={after} className={ROW}>
                <span className={OLD}>{hadBefore(had)}</span>
                <span className="sr-only">→</span>
                <span className={NEW}>{keptTogether(after)}</span>
              </li>
            ))}
            {more && <li className={OLD}>{more}</li>}
          </ul>
        </dd>
      )}
    </div>
  )
}

const ROW = 'flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5'
const OLD = 'text-muted-foreground min-w-0 tabular-nums [overflow-wrap:anywhere]'
const NEW = 'min-w-0 font-medium tabular-nums [overflow-wrap:anywhere]'

const byWhatItBecomes = (steps: WrittenField['steps']): [string, WrittenField['steps']][] =>
  [...new Set(steps.map(({ said }) => said.after))].map((after) => [after, steps.filter(({ said }) => said.after === after)])

const went = ({ before, after }: { before: string; after: string }): string => keptTogether(before ? `${before} → ${after}` : after)

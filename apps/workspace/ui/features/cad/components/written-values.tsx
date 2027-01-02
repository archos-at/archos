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
  const counted = steps.some(({ shown }) => shown !== null)
  const times = (shown: string | null): string => (shown ? `${t('change.times', { count: shown })} ` : '')
  return (
    <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5">
      <dt className="text-muted-foreground min-w-0 [overflow-wrap:anywhere]">
        {name}
        {some && ` ${t('change.ofAll', some)}`}
      </dt>
      {becomes !== null && (
        <dd className="min-w-0 font-medium tabular-nums [overflow-wrap:anywhere]">{isOne ? went(steps[0].said) : keptTogether(becomes)}</dd>
      )}
      {!isOne && steps.length > 0 && (
        <dd className="text-muted-foreground min-w-0 basis-full tabular-nums [overflow-wrap:anywhere]">
          {becomes !== null ? (
            keptTogether(`${t('change.was')} ${[...steps.map(({ said, shown }) => `${times(shown)}${said.before}`), ...(more ? [more] : [])].join(', ')}`)
          ) : (
            <ul className={cn('flex gap-y-0.5', counted ? 'flex-col' : 'flex-wrap gap-x-3')}>
              {steps.map(({ said, shown }, index) => (
                <li key={index}>{keptTogether(times(shown)) + went(said)}</li>
              ))}
              {more && <li>{more}</li>}
            </ul>
          )}
        </dd>
      )}
    </div>
  )
}

const went = ({ before, after }: { before: string; after: string }): string => keptTogether(before ? `${before} → ${after}` : after)

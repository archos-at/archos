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
export function WrittenValues({ rows, total, of }: { rows: readonly CadChangeRow[]; total: number; of?: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  return (
    <div className="arrives flex min-w-0 items-start gap-1.5 text-xs leading-snug" data-testid="cad-written-fields">
      <PencilLine className="text-muted-foreground mt-px size-3.5 shrink-0" aria-hidden />
      <div className="flex min-w-0 grow flex-col gap-1.5">
        {of && <p className="font-medium [overflow-wrap:anywhere]">{keptTogether(of)}</p>}
        <dl className="flex min-w-0 flex-col gap-1.5" aria-label={of ?? t('change.written')}>
          {words.written(rows, total).map((field, index) => (
            <Written key={`${field.name} ${index}`} field={field} />
          ))}
        </dl>
      </div>
    </div>
  )
}

const THINGS_SHOWN = 4

/** What changes at a storey, a layout or another thing of the project that is no element, under its name. */
export function WrittenSettings({ rows }: { rows: readonly CadChangeRow[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const things = [...Map.groupBy(rows, ({ type, elementId }) => [words.place(type, null), elementId].filter(Boolean).join(' '))]
  const shown = things.length === THINGS_SHOWN + 1 ? things : things.slice(0, THINGS_SHOWN)
  return (
    <>
      {shown.map(([name, own]) => (
        <WrittenValues key={name} rows={own} total={1} of={name} />
      ))}
      {things.length > shown.length && <p className="text-muted-foreground pl-5 text-xs">{t('plan.moreNamed', { count: things.length - shown.length })}</p>}
    </>
  )
}

function Written({ field: { name, some, becomes, steps, targets, moreTargets } }: { field: WrittenField }): JSX.Element {
  const t = useTranslations(cadCopy)
  const isOne = steps.length === 1
  const hadBefore = ({ had, others }: WrittenField['targets'][number]): string =>
    keptTogether([...had.map(({ said, shown }) => [shown && t('change.times', { count: shown }), said.before].filter(Boolean).join(' ')), ...(others ? [others] : [])].join(', '))
  return (
    <div className={ROW}>
      <dt className={cn(OLD, becomes === null && 'basis-full')}>
        {name}
        {some && ` ${t('change.ofAll', some)}`}
      </dt>
      {becomes !== null && <dd className={NEW}>{isOne ? went(steps[0].said) : keptTogether(becomes)}</dd>}
      {becomes !== null && !isOne && <dd className={cn(OLD, 'basis-full')}>{`${t('change.was')} ${hadBefore(targets[0])}`}</dd>}
      {becomes === null && steps.length > 0 && (
        <dd className="basis-full">
          <ul className="flex flex-col gap-0.5">
            {targets.map((target) => (
              <li key={target.after} className={ROW}>
                <span className={OLD}>{hadBefore(target)}</span>
                <span className="sr-only">→</span>
                <span className={NEW}>{keptTogether(target.after)}</span>
              </li>
            ))}
            {moreTargets && <li className={OLD}>{moreTargets}</li>}
          </ul>
        </dd>
      )}
    </div>
  )
}

const ROW = 'flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5'
const OLD = 'text-muted-foreground min-w-0 tabular-nums [overflow-wrap:anywhere]'
const NEW = 'min-w-0 font-medium tabular-nums [overflow-wrap:anywhere]'

const went = ({ before, after }: { before: string; after: string }): string => keptTogether(before ? `${before} → ${after}` : after)

'use client'

import type { JSX, ReactNode } from 'react'
import { Check } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { cn } from '@/lib/utils'
import { ROUND_GROUPS } from '../../lib/question-round'
import type { RoundRow } from './use-round-memory'

function Marker({ row, current }: { row: RoundRow; current: boolean }): JSX.Element {
  if (row.done) {
    return (
      <span aria-hidden className="bg-primary text-primary-foreground flex mt-px size-[18px] shrink-0 items-center justify-center rounded-full">
        <Check className="size-2.5" strokeWidth={4} />
      </span>
    )
  }
  return (
    <span
      aria-hidden
      className={cn(
        'mt-px size-[18px] shrink-0 rounded-full',
        current ? 'border-primary border-[5px]' : 'border-[1.5px]',
        !current && (row.group === 'contradiction' ? 'border-warning' : 'border-muted-foreground/50')
      )}
    />
  )
}

export function RoundList({
  rows,
  currentId,
  onChoose,
  note,
  footer,
}: {
  rows: readonly RoundRow[]
  currentId: string | null
  onChoose: (id: string) => void
  note?: ReactNode
  footer?: ReactNode
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const tStatus = (row: RoundRow, current: boolean): string =>
    row.done ? t('list.done') : current ? t('list.current') : t('list.open')
  return (
    <aside aria-labelledby="questions-list-title" className="hidden w-[280px] shrink-0 md:block" data-testid="questions-list">
      <h1 id="questions-list-title" className="ml-2.5 text-xl font-medium">
        {t('heading')}
      </h1>
      <p className="text-muted-foreground ml-2.5 mt-1 text-[13px]">{t('subtitle')}</p>
      {note && <div className="text-muted-foreground ml-2.5 mt-2 text-[13px] leading-snug">{note}</div>}
      {ROUND_GROUPS.map((group) => {
        const inGroup = rows.filter((row) => row.group === group)
        if (inGroup.length === 0) return null
        return (
          <section key={group} aria-labelledby={`questions-group-${group}`} data-testid={`questions-group-${group}`}>
            <SectionLabel as="h2" id={`questions-group-${group}`} className="mb-1.5 ml-2.5 mt-[18px]">
              {t(`groups.${group}`)}
            </SectionLabel>
            <ul>
              {inGroup.map((row) => {
                const current = row.id === currentId
                const body = (
                  <>
                    <GlyphSwap name={row.done ? 'done' : 'open'}>
                      <Marker row={row} current={current} />
                    </GlyphSwap>
                    <span className={cn('min-w-0 flex-1 text-pretty break-words', row.done && 'text-muted-foreground')}>{row.label}</span>
                    {row.value && (
                      <span className="text-muted-foreground max-w-[45%] shrink-0 truncate text-[13px]">{row.value}</span>
                    )}
                    <span className="sr-only">{tStatus(row, current)}</span>
                  </>
                )
                const rowClass = 'flex w-full items-start gap-2.5 rounded-[7px] px-2.5 py-[9px] text-left text-sm'
                return (
                  <li key={row.id}>
                    {row.done ? (
                      <div className={rowClass}>{body}</div>
                    ) : (
                      <button data-attr="intake-choose"
                        type="button"
                        aria-current={current ? 'true' : undefined}
                        onClick={() => onChoose(row.id)}
                        className={cn(
                          rowClass,
                          'focus-visible:ring-ring/60 hover:bg-hover focus-visible:ring-2',
                          current && 'bg-sheet ring-border ring-1 hover:bg-sheet'
                        )}
                      >
                        {body}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {footer && <div className="ml-2.5 mt-5">{footer}</div>}
    </aside>
  )
}

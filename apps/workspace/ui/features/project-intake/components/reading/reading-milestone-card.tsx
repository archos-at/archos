'use client'

import type { JSX, ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { Item, ItemList } from '@/components/ui/item'
import { useTranslations } from '@/i18n'
import type { Translator } from '@/i18n/translate'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import { cn } from '@/lib/utils'
import type { MilestoneState, ReadingMilestone } from './reading-milestones'

function StateMark({ state, running }: { state: MilestoneState; running: boolean }): JSX.Element {
  if (running) {
    return (
      <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
        <Spinner size="sm" />
      </span>
    )
  }
  if (state === 'done') {
    return (
      <span aria-hidden className="bg-success text-background flex size-5 shrink-0 items-center justify-center rounded-full">
        <Check className="size-3" strokeWidth={3} />
      </span>
    )
  }
  if (state === 'attention') {
    return (
      <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
        <span className="bg-warning size-2.5 rounded-full" />
      </span>
    )
  }
  return <span aria-hidden className="border-strong size-5 shrink-0 rounded-full border" />
}

interface RowWords {
  label: string
  value: ReactNode
  quiet: boolean
}

function place(site: Extract<ReadingMilestone, { id: 'site' }>['site']): string {
  return [site.federalState, site.municipality && site.municipality !== site.federalState ? site.municipality : null]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

function siteWords(milestone: Extract<ReadingMilestone, { id: 'site' }>, t: Translator): RowWords {
  const { site, state } = milestone
  if (state === 'active') return { label: t('milestones.site.searching'), value: t('milestones.later'), quiet: true }
  if (state === 'attention') return { label: t('milestones.site.open'), value: t('milestones.site.asked'), quiet: false }
  if (!site.source) return { label: t('milestones.site.open'), value: t('milestones.later'), quiet: true }
  const unconfirmed = site.source === 'document' && !site.confirmed
  return {
    label: unconfirmed ? t('milestones.site.suggested') : t('milestones.site.done'),
    value: unconfirmed ? `${place(site)} · ${t('milestones.site.toConfirm')}` : place(site),
    quiet: false,
  }
}

function countWords(
  milestone: Extract<ReadingMilestone, { id: 'values' | 'contradictions' | 'gaps' }>,
  t: Translator
): RowWords {
  const { id, count, state } = milestone
  const label = t(`milestones.${id}.label`)
  if (state === 'pending' && id === 'gaps') return { label, value: t('milestones.later'), quiet: true }
  if (count > 0) return { label, value: state === 'attention' ? `${count} · ${t('milestones.states.attention')}` : count, quiet: false }
  return { label, value: state === 'done' ? t('milestones.none') : t('milestones.noneYet'), quiet: true }
}

function wordsOf(milestone: ReadingMilestone, t: Translator): RowWords {
  return milestone.id === 'site' ? siteWords(milestone, t) : countWords(milestone, t)
}

export function ReadingMilestoneCard({ milestones, reading = false }: { milestones: readonly ReadingMilestone[]; reading?: boolean }): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  return (
    <section className="bg-card rounded-surface shadow-xs">
      <h2 id="reading-milestones-title" className="flex min-h-[52px] items-center px-[18px] text-base font-medium">
        {t('milestones.label')}
      </h2>
      <ItemList
        as="ol"
        aria-labelledby="reading-milestones-title"
        aria-live="polite"
        className="border-border/70 divide-border/70 rounded-none border-0 border-t bg-transparent shadow-none"
        data-testid="reading-milestones"
      >
        {milestones.map((milestone) => {
          const words = wordsOf(milestone, t)
          const number = typeof words.value === 'number'
          return (
            <Item
              as="li"
              key={milestone.id}
              className="min-h-[52px] gap-3 px-[18px] py-3 text-[15px] hover:bg-transparent"
              data-testid={`reading-milestone-${milestone.id}`}
              data-state={milestone.state}
            >
              <StateMark state={milestone.state} running={reading && milestone.id === 'values'} />
              <span className={cn('min-w-0 flex-1', milestone.state === 'pending' && 'text-muted-foreground')}>
                {words.label}
                {milestone.state !== 'attention' && <span className="sr-only"> ({t(`milestones.states.${milestone.state}`)})</span>}
              </span>
              <span
                className={cn(
                  'text-right tabular-nums',
                  number ? 'shrink-0 font-medium' : 'min-w-0 max-w-[60%]',
                  milestone.state === 'attention' ? 'text-warning font-medium' : words.quiet ? 'text-muted-foreground text-sm' : 'font-medium'
                )}
              >
                {words.value}
              </span>
            </Item>
          )
        })}
      </ItemList>
    </section>
  )
}

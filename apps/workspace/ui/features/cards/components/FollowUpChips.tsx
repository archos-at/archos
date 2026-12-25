'use client'

import { type FC } from 'react'
import { CornerDownRight, type LucideIcon } from 'lucide-react'
import { SectionLabel } from '@/components/ui/section-label'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { StoredFollowUp } from '@/lib/conversations/message-stages'

export interface FollowUpAction {
  key: string
  label: string
  prefill: string
  icon?: LucideIcon
}

interface FollowUpChip extends FollowUpAction {
  title?: string
  testId?: string
}

interface FollowUpChipsProps {
  items: StoredFollowUp[]
  actions?: FollowUpAction[]
}

const CHIP = cn(
  'group inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-control px-[13px] py-1',
  'max-sm:min-w-[12rem] bg-card text-foreground/85 shadow-xs card-caption font-medium',
  'transition-colors duration-quick ease-out motion-reduce:transition-none',
  'hover:bg-sheet-hover hover:text-foreground',
  'focus-visible:ring-ring/50 focus-visible:ring-2',
  'pointer-coarse:min-h-11',
)

export const usableFollowUps = (items: StoredFollowUp[]): StoredFollowUp[] =>
  items.filter((item) => Boolean(item?.question))

export const FollowUpChips: FC<FollowUpChipsProps> = ({ items, actions = [] }) => {
  const t = useTranslations(chatCopy)
  const setComposerPrefill = useChatStore((s) => s.setComposerPrefill)
  const chips: FollowUpChip[] = [
    ...usableFollowUps(items).map(({ question, hint }, index) => ({
      key: `${question}-${index}`,
      label: question,
      prefill: question,
      title: hint ? `${question} — ${hint}` : question,
    })),
    ...actions.map((action) => ({ ...action, testId: `follow-up-action-${action.key}` })),
  ]

  if (chips.length === 0) return null

  return (
    <div className="flex flex-col gap-2.5">
      <SectionLabel>{t('cards.followUps.eyebrow')}</SectionLabel>

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('cards.followUps.groupAria')}
      >
        {chips.map(({ key, label, prefill, title, testId, icon: Icon = CornerDownRight }) => (
          <button
            key={key}
            type="button"
            title={title}
            data-testid={testId}
            onClick={() => setComposerPrefill(prefill)}
            className={CHIP}
          >
            <Icon
              className="text-subtle group-hover:text-foreground size-3.5 shrink-0 transition-colors duration-quick ease-out motion-reduce:transition-none"
              aria-hidden="true"
            />
            <span className="max-sm:text-left sm:truncate">{label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

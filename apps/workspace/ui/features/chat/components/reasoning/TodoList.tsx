'use client'

import { type FC } from 'react'
import { Check, Circle, CircleDot } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { StoredTodo, TodoStatus } from '@/lib/conversations/message-provenance'

const ICONS = { pending: Circle, in_progress: CircleDot, completed: Check } as const

const shownStatus = (status: TodoStatus, live: boolean): TodoStatus =>
  status === 'in_progress' && !live ? 'pending' : status

export const TodoList: FC<{ todos: readonly StoredTodo[]; live: boolean; className?: string }> = ({
  todos,
  live,
  className,
}) => {
  const t = useTranslations(chatCopy)
  const done = todos.filter((todo) => todo.status === 'completed').length
  const heading = t('thinking.todos.heading')
  return (
    <div data-testid="todo-list" className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <SectionLabel>{heading}</SectionLabel>
        <span className="text-muted-foreground text-xs tabular-nums">
          {t('thinking.todos.progress', { done, total: todos.length })}
        </span>
      </div>
      <ul aria-label={heading} className="flex flex-col gap-1">
        {todos.map((todo, index) => {
          const status = shownStatus(todo.status, live)
          const Icon = ICONS[status]
          return (
            <li
              key={`${index}:${todo.text}`}
              data-status={status}
              className="grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 text-[13px] leading-[19px]"
            >
              <span className="relative mt-0.5 flex size-4">
                <GlyphSwap name={status}>
                  <Icon
                    aria-hidden
                    strokeWidth={1.8}
                    className={cn(
                      'size-4',
                      status === 'in_progress'
                        ? 'text-foreground animate-caret-breathe motion-reduce:animate-none'
                        : 'text-muted-foreground'
                    )}
                  />
                </GlyphSwap>
              </span>
              <span
                className={cn(
                  '[overflow-wrap:anywhere]',
                  status === 'completed' ? 'text-muted-foreground' : 'text-foreground',
                  status === 'in_progress' && 'font-medium'
                )}
              >
                {todo.text}
                <span className="sr-only">{`, ${t(`thinking.todos.status.${status}`)}`}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

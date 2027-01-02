'use client'

import type { FC, Ref } from 'react'
import { Check, ChevronDown, ChevronLeft } from 'lucide-react'
import { TextSwap } from '@/components/motion/text-swap'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { THREAD_COLUMN_INNER, THREAD_GUTTER } from '@/components/ui/thread-column'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { Subagent } from '../../lib/subagents'
import { SubagentGlyph, subagentName } from './SubagentGlyph'

const TITLE = 'flex min-h-9 min-w-0 items-center rounded-control px-1 text-left text-sm font-medium pointer-coarse:min-h-11 max-md:text-section'

interface HeaderProps {
  agents: readonly Subagent[]
  shown: Subagent
  onShow: (runId: string) => void
  onLeave: () => void
  back: Ref<HTMLButtonElement>
}

/** The chat's own header, with the subagent's name for a title; the title leads to the others. */
export const SubagentHeader: FC<HeaderProps> = ({ agents, shown, onShow, onLeave, back }) => {
  const t = useTranslations(chatCopy)
  const name = (
    <span className="flex min-w-0 items-center gap-2">
      <SubagentGlyph status={shown.status} />
      <TextSwap className="truncate">{subagentName(shown, t)}</TextSwap>
      <span className="sr-only">{`, ${t(`thinking.subagents.status.${shown.status}`)}`}</span>
    </span>
  )
  return (
    <header className={cn(THREAD_GUTTER, 'after:from-background relative z-10 shrink-0 pt-[max(0.5rem,var(--chat-inset-top,env(safe-area-inset-top)))] pb-1 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:to-transparent max-md:px-[0.3125rem]')}>
      <div className={cn(THREAD_COLUMN_INNER, 'flex min-h-9 items-center gap-0.5 md:-ml-2')}>
        <Button ref={back} variant="ghost" size="icon" data-attr="subagent-leave" onClick={onLeave} aria-label={t('thinking.subagents.back')} title={t('thinking.subagents.back')} className="size-8 shrink-0 pointer-coarse:size-11">
            <ChevronLeft className="size-4 pointer-coarse:size-[1.375rem]" aria-hidden />
          </Button>
        {agents.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" data-attr="subagent-others" className={cn(TITLE, 'hover:bg-hover cursor-pointer gap-1', PRESSABLE, FOCUS_RING)}>
                {name}
                <ChevronDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64" aria-label={t('thinking.subagents.heading')}>
              {agents.map((agent) => (
                <DropdownMenuItem key={agent.runId} data-attr="subagent-switch" onSelect={() => onShow(agent.runId)} aria-current={agent === shown || undefined} className={agent === shown ? 'font-medium' : undefined}>
                  <SubagentGlyph status={agent.status} />
                  <span className="min-w-0 truncate">{subagentName(agent, t)}</span>
                  <span className="sr-only">{`, ${t(`thinking.subagents.status.${agent.status}`)}`}</span>
                  {agent === shown && <Check className="ml-auto size-4" aria-hidden />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className={TITLE}>{name}</div>
        )}
      </div>
    </header>
  )
}

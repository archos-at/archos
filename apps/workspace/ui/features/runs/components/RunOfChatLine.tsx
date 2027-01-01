'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useChatStore } from '@/features/chat/store'
import { useLocale, useTranslations } from '@/i18n'
import { runsCopy } from '@/i18n/namespaces/runs'
import { formatWeekdayTime } from '@/lib/format'
import { useReadRunOfChat, useRunOfChat } from '@/features/chat/run-of-chat'
import { automationPageHref } from '../lib/automation-href'

export function RunOfChatDate(): JSX.Element | null {
  const t = useTranslations(runsCopy)
  const { locale } = useLocale()
  useReadRunOfChat()
  const run = useRunOfChat()
  if (!run?.createdAt) return null
  return (
    <span className="arrives text-muted-foreground flex shrink-0 items-center gap-1 px-1 text-xs whitespace-nowrap max-sm:hidden" data-testid="run-of-chat">
      <Zap className="size-3.5 shrink-0" aria-hidden />
      {t('chat.runOf', { when: formatWeekdayTime(run.createdAt, locale) })}
    </span>
  )
}

/** The phone's header has no room for the button. */
export function AllRunsMenuItem(): JSX.Element | null {
  const t = useTranslations(runsCopy)
  const projectId = useChatStore((state) => state.projectId)
  const run = useRunOfChat()
  if (!run || !projectId) return null
  return (
    <DropdownMenuItem asChild className="sm:hidden" data-testid="run-of-chat-all-menu" data-attr="run-of-chat-all">
      <Link href={automationPageHref(projectId, run.taskId)}>
        <Zap className="size-4" aria-hidden />
        {t('chat.allRuns')}
      </Link>
    </DropdownMenuItem>
  )
}

export function AllRunsButton(): JSX.Element | null {
  const t = useTranslations(runsCopy)
  const projectId = useChatStore((state) => state.projectId)
  const run = useRunOfChat()
  if (!run || !projectId) return null
  return (
    <Button asChild variant="ghost" size="sm" className="arrives h-7 rounded-[5px] px-2 text-xs font-medium" data-testid="run-of-chat-all" data-attr="run-of-chat-all">
      <Link href={automationPageHref(projectId, run.taskId)}>
        {t('chat.allRuns')}
      </Link>
    </Button>
  )
}

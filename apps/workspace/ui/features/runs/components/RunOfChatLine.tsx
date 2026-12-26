'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useLocale, useTranslations } from '@/i18n'
import { runsCopy } from '@/i18n/namespaces/runs'
import { formatWeekdayTime } from '@/lib/format'
import { useReadRunOfChat, useRunOfChat } from '../hooks/use-run-of-chat'
import { automationPageHref } from '../lib/automation-href'

export function RunOfChatDate(): JSX.Element | null {
  const t = useTranslations(runsCopy)
  const { locale } = useLocale()
  useReadRunOfChat()
  const run = useRunOfChat()
  if (!run?.createdAt) return null
  return (
    <span className="text-muted-foreground flex min-w-0 items-center gap-1 px-1 text-xs" data-testid="run-of-chat">
      <Zap className="size-3.5 shrink-0" aria-hidden />
      {t('chat.runOf', { when: formatWeekdayTime(run.createdAt, locale) })}
    </span>
  )
}

export function AllRunsButton(): JSX.Element | null {
  const t = useTranslations(runsCopy)
  const projectId = useChatStore((state) => state.projectId)
  const run = useRunOfChat()
  if (!run || !projectId) return null
  return (
    <Button asChild variant="ghost" size="sm" className="h-7 rounded-[5px] px-2 text-xs font-medium">
      <Link href={automationPageHref(projectId, run.taskId)} data-testid="run-of-chat-all">
        {t('chat.allRuns')}
      </Link>
    </Button>
  )
}

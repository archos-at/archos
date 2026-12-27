'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { automationPageHref } from '../lib/automation-href'
import { useRunOfChat } from '@/features/chat/run-of-chat'

/** In the chat of a run that waits for its answer: leaves the question open and goes to the automation. */
export function useAnswerLater(): (() => void) | null {
  const router = useRouter()
  const run = useRunOfChat()
  const projectId = useChatStore((state) => state.projectId)
  const href = run && projectId && isActiveTaskRunStatus(run.status) ? automationPageHref(projectId, run.taskId) : null
  return useMemo(() => (href ? () => router.push(href) : null), [href, router])
}

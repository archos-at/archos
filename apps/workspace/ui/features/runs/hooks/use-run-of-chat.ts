'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { useChatStore } from '@/features/chat/store'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { fetchDatedRunView } from '@/lib/runs/run-view-client'
import { runIdNamedBy } from '@/lib/tasks/task-thread'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'

const SETTLES_WITHIN_MS = 3_000

interface RunsOfChats {
  views: Readonly<Record<string, RunView>>
}

const useRunsOfChats = create<RunsOfChats>()(() => ({ views: {} }))
const reading = new Map<string, Promise<void>>()

export function readRunOfChat(projectId: string, runId: string): Promise<void> {
  const underWay = reading.get(runId)
  if (underWay) return underWay
  const read = fetchDatedRunView(projectId, runId)
    .then((view) => useRunsOfChats.setState(({ views }) => ({ views: { ...views, [runId]: view } })))
    .catch(() => undefined)
    .finally(() => reading.delete(runId))
  reading.set(runId, read)
  return read
}

/** The run whose own chat is open, or null in every other chat. */
export function useRunOfChat(): RunView | null {
  const runId = useChatStore((state) => runIdNamedBy(state.currentConversation?.id ?? ''))
  const projectId = useChatStore((state) => state.projectId)
  return useRunsOfChats(({ views }) => (runId && projectId ? (views[runId] ?? null) : null))
}

/** Reads the run once per place that shows the chat, and again when an answer in it ends. */
export function useReadRunOfChat(): void {
  const runId = useChatStore((state) => runIdNamedBy(state.currentConversation?.id ?? ''))
  const projectId = useChatStore((state) => state.projectId)
  const answering = useChatStore((state) => state.isStreaming)
  useEffect(() => {
    if (!runId || !projectId || answering) return
    void readRunOfChat(projectId, runId)
    const again = setTimeout(() => {
      const view = useRunsOfChats.getState().views[runId]
      if (view && isActiveTaskRunStatus(view.status)) void readRunOfChat(projectId, runId)
    }, SETTLES_WITHIN_MS)
    return () => clearTimeout(again)
  }, [runId, projectId, answering])
}

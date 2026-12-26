'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { useChatStore } from './store'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { fetchDatedRunView } from '@/lib/runs/run-view-client'
import { runIdNamedBy } from '@/lib/tasks/task-thread'
import { isActiveTaskRunStatus, RUN_STATUSES_WITH_A_JOB } from '@/lib/tasks/task-vocabulary'

const READ_AGAIN_MS = 4_000
const READS_WITHOUT_A_VIEW = 5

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

type OpenChat = Pick<ReturnType<typeof useChatStore.getState>, 'currentConversation' | 'projectId'>

/** Every chat's id has the shape of a run's, so the server's mark says which chats a run opened. */
const runNamedBy = ({ currentConversation, projectId }: OpenChat): string | null =>
  projectId && currentConversation?.startedByAgent ? runIdNamedBy(currentConversation.id) : null

const works = (view: RunView): boolean => RUN_STATUSES_WITH_A_JOB.includes(view.status)

/** The run whose own chat is open, or null in every other chat. */
export function useRunOfChat(): RunView | null {
  const runId = useChatStore(runNamedBy)
  return useRunsOfChats(({ views }) => (runId ? (views[runId] ?? null) : null))
}

/** Whether the open chat's run may still turn out to need an approval. */
export function useRunOfChatIsOpen(): boolean {
  const runId = useChatStore(runNamedBy)
  const run = useRunOfChat()
  return runId !== null && (run === null || isActiveTaskRunStatus(run.status))
}

/** Reads the run of the open chat, again with each message in it, and every few seconds while a job works on it. */
export function useReadRunOfChat(): void {
  const runId = useChatStore(runNamedBy)
  const projectId = useChatStore((state) => state.projectId)
  const answering = useChatStore((state) => state.isStreaming)
  const messages = useChatStore((state) => state.currentConversation?.messages?.length ?? 0)
  useEffect(() => {
    if (!runId || !projectId || answering) return
    void readRunOfChat(projectId, runId)
    let missed = 0
    const again = setInterval(() => {
      const view = useRunsOfChats.getState().views[runId]
      if (view ? works(view) : missed++ < READS_WITHOUT_A_VIEW) void readRunOfChat(projectId, runId)
    }, READ_AGAIN_MS)
    return () => clearInterval(again)
  }, [runId, projectId, answering, messages])
}

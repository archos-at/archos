'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { useChatStore } from './store'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { fetchDatedRunView, RunViewError } from '@/lib/runs/run-view-client'
import { runIdNamedBy } from '@/lib/tasks/task-thread'
import { isActiveTaskRunStatus, RUN_STATUSES_WITH_A_JOB } from '@/lib/tasks/task-vocabulary'

const READ_AGAIN_MS = 4_000
const READS_AFTER_AN_ANSWER = 8
/** A run's chat exists a moment before its run does, so one refused read does not settle that a chat has none. */
const REFUSALS_THAT_SETTLE = 2

interface RunsOfChats {
  views: Readonly<Record<string, RunView>>
  refusals: Readonly<Record<string, number>>
}

const useRunsOfChats = create<RunsOfChats>()(() => ({ views: {}, refusals: {} }))
const reading = new Map<string, Promise<void>>()

export function readRunOfChat(projectId: string, runId: string): Promise<void> {
  const underWay = reading.get(runId)
  if (underWay) return underWay
  const read = fetchDatedRunView(projectId, runId)
    .then((view) => useRunsOfChats.setState(({ views, refusals }) => ({ views: { ...views, [runId]: view }, refusals: { ...refusals, [runId]: 0 } })))
    .catch((error: unknown) => {
      if (!(error instanceof RunViewError) || ![403, 404].includes(error.status)) return
      useRunsOfChats.setState(({ refusals }) => ({ refusals: { ...refusals, [runId]: (refusals[runId] ?? 0) + 1 } }))
    })
    .finally(() => reading.delete(runId))
  reading.set(runId, read)
  return read
}

const hasNoRun = ({ refusals }: RunsOfChats, runId: string): boolean => (refusals[runId] ?? 0) >= REFUSALS_THAT_SETTLE

type OpenChat = Pick<ReturnType<typeof useChatStore.getState>, 'currentConversation' | 'projectId'>

const runNamedBy = ({ currentConversation, projectId }: OpenChat): string | null =>
  projectId && currentConversation?.startedByAgent ? runIdNamedBy(currentConversation.id) : null

/** An answer ends its turn before it is saved, and only the save ends a waiting run, so that one is read a few times more. */
function readsAgain(runId: string, reads: number): boolean {
  const runs = useRunsOfChats.getState()
  if (hasNoRun(runs, runId)) return false
  const view = runs.views[runId]
  return !view || RUN_STATUSES_WITH_A_JOB.includes(view.status) || (view.status === 'waiting' && reads < READS_AFTER_AN_ANSWER)
}

export function useRunOfChat(): RunView | null {
  const runId = useChatStore(runNamedBy)
  return useRunsOfChats(({ views }) => (runId ? (views[runId] ?? null) : null))
}

/** Whether the open chat's run may still turn out to need an approval. */
export function useRunOfChatIsOpen(): boolean {
  const runId = useChatStore(runNamedBy)
  const run = useRunOfChat()
  const absent = useRunsOfChats((runs) => runId !== null && hasNoRun(runs, runId))
  return runId !== null && !absent && (run === null || isActiveTaskRunStatus(run.status))
}

export function useReadRunOfChat(): void {
  const runId = useChatStore(runNamedBy)
  const projectId = useChatStore((state) => state.projectId)
  const answering = useChatStore((state) => state.isStreaming)
  const messages = useChatStore((state) => state.currentConversation?.messages?.length ?? 0)
  useEffect(() => {
    if (!runId || !projectId || answering) return
    void readRunOfChat(projectId, runId)
    let reads = 0
    const again = setInterval(() => {
      if (readsAgain(runId, reads++)) void readRunOfChat(projectId, runId)
    }, READ_AGAIN_MS)
    return () => clearInterval(again)
  }, [runId, projectId, answering, messages])
}

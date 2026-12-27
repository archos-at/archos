'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ChatMessage } from '@/features/chat/types'
import { useChatStore } from '@/features/chat/store'
import { isTerminalRunStatus, type RunLedger } from '@/lib/runs/run-ledger-types'
import { cancelRun, fetchLiveRunView, fetchRunView } from '@/lib/runs/run-view-client'
import { runDisplayStatus } from '@/lib/runs/run-vocabulary'

export interface UseRunLedgerInput {
  message: Pick<ChatMessage, 'id' | 'runLedger'>
  projectId?: string | null
  conversationId?: string | null
}

export interface UseRunLedgerResult {
  ledger: RunLedger | null
  cancel: (() => Promise<void>) | null
}

function notOlder(current: RunLedger | null, candidate: RunLedger): RunLedger {
  if (!current) return candidate
  return candidate.updatedAt > current.updatedAt ? candidate : current
}

export function useRunLedger({
  message,
  projectId,
  conversationId,
}: UseRunLedgerInput): UseRunLedgerResult {
  const stored = message.runLedger ?? null
  const [ledger, setLedger] = useState<RunLedger | null>(stored)

  useEffect(() => {
    if (stored) setLedger((current) => notOlder(current, stored))
  }, [stored])

  const runId = ledger?.runId ?? null
  const terminal = ledger ? isTerminalRunStatus(runDisplayStatus(ledger)) : true

  const messageId = message.id
  useEffect(() => {
    if (!ledger || !conversationId || !messageId) return
    if (stored && runDisplayStatus(stored) === runDisplayStatus(ledger)) return
    if (stored && stored.updatedAt >= ledger.updatedAt) return
    useChatStore.getState().patchConversationMessage(conversationId, messageId, {
      runLedger: ledger,
    })
  }, [ledger, stored, conversationId, messageId])

  useEffect(() => {
    if (terminal || !runId || !projectId) return

    let cancelled = false
    fetchLiveRunView(projectId, runId)
      .then((view) => {
        const fetched = view.ledger
        if (!cancelled && fetched) setLedger((current) => notOlder(current, fetched))
      })
      .catch(() => {
        // Fail-open: the stored ledger stays on screen.
      })

    return () => {
      cancelled = true
    }
  }, [runId, projectId, terminal])

  const cancel = useCallback(async (): Promise<void> => {
    if (!runId || !projectId) return
    try {
      const view = await cancelRun(projectId, runId)
      if (view.ledger) setLedger((current) => notOlder(current, view.ledger as RunLedger))
    } catch {
      try {
        const view = await fetchRunView(projectId, runId)
        if (view.ledger) setLedger((current) => notOlder(current, view.ledger as RunLedger))
      } catch {
        // Fail-open: the stored ledger stays on screen.
      }
    }
  }, [runId, projectId])

  return {
    ledger,
    cancel: terminal || !runId || !projectId ? null : cancel,
  }
}

'use client'

import { useEffect, useState } from 'react'
import type { RunLedger, RunView } from '@/lib/runs/run-ledger-types'
import { fetchRunView } from '@/lib/runs/run-view-client'

export interface UseTaskRunInput {
  projectId: string
  runId: string | null
  revision?: string
}

export type RunReport = NonNullable<RunView['report']>

export interface UseTaskRun {
  ledger: RunLedger | null
  report: RunReport | null
  loading: boolean
  failed: boolean
}

interface LoadedRun {
  key: string | null
  ledger: RunLedger | null
  report: RunReport | null
  failed: boolean
}

const EMPTY: LoadedRun = { key: null, ledger: null, report: null, failed: false }

export function useTaskRun({ projectId, runId, revision }: UseTaskRunInput): UseTaskRun {
  const requestKey = runId ? `${projectId}\u0000${runId}\u0000${revision ?? ''}` : null
  const [state, setState] = useState<LoadedRun>(EMPTY)

  useEffect(() => {
    if (requestKey === null || runId === null) {
      setState((current) => (current.key === null ? current : EMPTY))
      return
    }
    let active = true
    fetchRunView(projectId, runId)
      .then((view) => {
        if (!active) return
        setState({ key: requestKey, ledger: view.ledger, report: view.report ?? null, failed: false })
      })
      .catch(() => {
        if (!active) return
        setState({ key: requestKey, ledger: null, report: null, failed: true })
      })
    return () => {
      active = false
    }
  }, [projectId, runId, requestKey])

  if (requestKey === null) return { ledger: null, report: null, loading: false, failed: false }
  if (state.key !== requestKey) {
    return { ledger: null, report: null, loading: true, failed: false }
  }
  return {
    ledger: state.ledger,
    report: state.report,
    loading: false,
    failed: state.failed,
  }
}

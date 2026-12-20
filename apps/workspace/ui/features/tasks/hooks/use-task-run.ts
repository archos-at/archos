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

export function useTaskRun({ projectId, runId, revision }: UseTaskRunInput): UseTaskRun {
  const [ledger, setLedger] = useState<RunLedger | null>(null)
  const [report, setReport] = useState<RunReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!runId) {
      setLedger(null)
      setReport(null)
      setFailed(false)
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setFailed(false)
    fetchRunView(projectId, runId)
      .then((view) => {
        if (!active) return
        setLedger(view.ledger)
        setReport(view.report ?? null)
      })
      .catch(() => {
        if (!active) return
        setLedger(null)
        setReport(null)
        setFailed(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [projectId, runId, revision])

  return { ledger, report, loading, failed }
}

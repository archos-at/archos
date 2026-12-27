'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { attachConfirmations, type BimCheckConfirmation } from '@/lib/bim/rule-confirmations'
import { getJson, type AsyncState } from '../lib/async-request'
import { selectCompliance, type BimComplianceView } from '../lib/model-query-results'
import { useModelQuery } from './use-model-query'

const REQUEST = { op: 'compliance' as const }

export function useBimCompliance(
  projectId: string | null,
  modelId: string | null,
  seriesModelIds: readonly string[] = []
): AsyncState<BimComplianceView> & {
  confirm: (ruleId: string, note: string) => Promise<void>
  withdraw: (ruleId: string) => Promise<void>
  reload: () => void
  confirmationsFailed: boolean
  reloadConfirmations: () => void
} {
  const run = useModelQuery(modelId, REQUEST, selectCompliance)
  const [confirmations, setConfirmations] = useState<BimCheckConfirmation[]>([])
  const [confirmationsFailed, setConfirmationsFailed] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!projectId) return
    let cancelled = false
    getJson<{ confirmations: BimCheckConfirmation[] }>(`/api/projects/${projectId}/bim/checks`)
      .then((body) => {
        if (cancelled) return
        setConfirmations(body.confirmations)
        setConfirmationsFailed(false)
      })
      .catch(() => {
        if (cancelled) return
        setConfirmations([])
        setConfirmationsFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, tick])

  const write = useCallback(
    async (method: 'POST' | 'DELETE', body: Record<string, unknown>) => {
      if (!projectId) return
      await getJson(`/api/projects/${projectId}/bim/checks`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      setTick((value) => value + 1)
    },
    [projectId]
  )

  const data = useMemo(() => {
    if (!run.data || !modelId) return run.data
    return {
      ...run.data,
      rules: attachConfirmations(run.data.rules, confirmations, modelId, [
        ...seriesModelIds,
        modelId,
      ]),
    }
  }, [run.data, confirmations, modelId, seriesModelIds])

  return {
    ...run,
    data,
    confirmationsFailed,
    reloadConfirmations: useCallback(() => setTick((value) => value + 1), []),
    confirm: useCallback(
      (ruleId: string, note: string) =>
        write('POST', { ruleId, modelId, note: note === '' ? null : note }),
      [write, modelId]
    ),
    withdraw: useCallback(
      (ruleId: string) => write('DELETE', { ruleId, modelId }),
      [write, modelId]
    ),
  }
}

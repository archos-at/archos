'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { bimRuleFacts, type BimRuleFacts } from '@/lib/bim/rule-facts'
import { getJson } from '../lib/async-request'

export type BimRuleFactKey = 'buildingClass' | 'mainUse'

export function useProjectRuleFacts(projectId: string | null): BimRuleFacts & {
  missing: BimRuleFactKey[]
  ready: boolean
  failed: boolean
  reload: () => void
} {
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  const [facts, setFacts] = useState<BimRuleFacts>({ buildingClass: null, mainUse: null })

  useEffect(() => {
    if (!projectId) {
      setReady(true)
      return
    }
    setReady(false)
    setFailed(false)
    setFacts({ buildingClass: null, mainUse: null })
    let cancelled = false
    getJson<{ facts?: Record<string, { value?: unknown }> }>(`/api/projects/${projectId}/profile`)
      .then((profile) => {
        if (cancelled) return
        setFacts(bimRuleFacts(profile.facts ?? {}))
      })
      .catch(() => {
        if (!cancelled) setFacts({ buildingClass: null, mainUse: null })
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, tick])

  const missing = useMemo(() => {
    if (failed || !ready) return []
    const gaps: BimRuleFactKey[] = []
    if (facts.buildingClass === null) gaps.push('buildingClass')
    if (facts.mainUse === null) gaps.push('mainUse')
    return gaps
  }, [facts, failed, ready])

  return { ...facts, missing, ready, failed, reload: useCallback(() => setTick((v) => v + 1), []) }
}

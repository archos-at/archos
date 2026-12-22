import { useCallback, useMemo, useRef, useState } from 'react'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { callTool, tellAssistant } from '../host/call-tool'
import type { HostApp } from '../host/host-app'
import { planOfResult, type SitePlan } from './plan-of-result'

type Input = Readonly<Record<string, unknown>>

interface Shown {
  input: Input
  plan: SitePlan
}

/** The plan the assistant asked for, then each one the person asks for in the view: the same tool, with their figures. */
export function useSitePlan(app: HostApp, input: Input | null, result: CallToolResult) {
  const given = useMemo(() => planOfResult(result), [result])
  const [own, setOwn] = useState<{ of: CallToolResult; shown: Shown } | null>(null)
  const [wanted, setWanted] = useState<Input | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const shown: Shown | null = own?.of === result ? own.shown : given && { input: input ?? {}, plan: given }

  const ask = useCallback(
    async (next: Input, told: (plan: SitePlan) => string) => {
      const run = (latest.current += 1)
      setWanted(next)
      setFailed(false)
      const plan = await callTool(app, 'dxf-measure', next).then(planOfResult, () => null)
      if (run !== latest.current) return
      setWanted(null)
      if (!plan) return setFailed(true)
      setOwn({ of: result, shown: { input: next, plan } })
      await tellAssistant(app, told(plan))
    },
    [app, result],
  )
  return { shown, wanted, failed, ask }
}

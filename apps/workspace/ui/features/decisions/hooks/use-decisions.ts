'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readDecisions } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionList } from '@/lib/project-decisions/wire'

const PAGE = 200

export interface DecisionsState {
  decisions: DecisionView[]
  folders: DecisionList['folders']
  mayRecord: boolean
  leads: boolean
  load: 'loading' | 'ready' | 'error'
  /** Whether everything is here: a folder read from half the log could call something in force that is not. */
  rest: 'loading' | 'complete' | 'error'
  refresh: () => Promise<void>
  /** A decision as the server just answered it, shown before the log is read again. */
  put: (decision: DecisionView) => void
}

type Log = Pick<DecisionList, 'decisions' | 'folders' | 'mayRecord' | 'leads'>
const NOTHING: Log = { decisions: [], folders: [], mayRecord: false, leads: false }

const once = (decisions: readonly DecisionView[]): DecisionView[] => [...new Map(decisions.map((decision) => [decision.id, decision])).values()]

export function useDecisions(projectId: string, initial: DecisionList | null): DecisionsState {
  const [log, setLog] = useState<Log>(initial ?? NOTHING)
  const [load, setLoad] = useState<DecisionsState['load']>(initial ? 'ready' : 'loading')
  const [rest, setRest] = useState<DecisionsState['rest']>(initial && initial.nextCursor === null ? 'complete' : 'loading')
  const latest = useRef(0)
  const shown = useRef(initial !== null)

  const refresh = useCallback(async () => {
    const read = ++latest.current
    try {
      let page = await readDecisions(projectId, { limit: PAGE })
      const first = page
      const all = [...page.decisions]
      while (page.nextCursor !== null) {
        if (latest.current !== read) return
        if (!shown.current) {
          shown.current = true
          setLog({ ...first, decisions: once(all) })
          setLoad('ready')
          setRest('loading')
        }
        page = await readDecisions(projectId, { limit: PAGE, cursor: page.nextCursor })
        all.push(...page.decisions)
      }
      if (latest.current !== read) return
      shown.current = true
      setLog({ ...first, decisions: once(all) })
      setLoad('ready')
      setRest('complete')
    } catch {
      if (latest.current !== read) return
      if (shown.current) setRest((was) => (was === 'complete' ? was : 'error'))
      else setLoad('error')
    }
  }, [projectId])

  useEffect(() => {
    void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const put = useCallback((decision: DecisionView) => {
    setLog((was) => ({
      ...was,
      decisions: was.decisions.some(({ id }) => id === decision.id)
        ? was.decisions.map((one) => (one.id === decision.id ? decision : one))
        : [decision, ...was.decisions],
    }))
  }, [])

  return { ...log, load, rest, refresh, put }
}

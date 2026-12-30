'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { isKeepRunWorking, type KeepRunView } from '@/lib/file-server/keep-runs/types'
import { copyRunsOf, type CopyRuns } from '../lib/copy-runs'

const NONE: readonly KeepRunView[] = []

export interface CopyRunsNow {
  runs: readonly KeepRunView[]
  store: CopyRuns
}

export function useCopyRuns(projectId: string): CopyRunsNow {
  const store = copyRunsOf(projectId)
  return { runs: useSyncExternalStore(store.subscribe, store.snapshot, () => NONE), store }
}

/** Calls back once a copy that was seen running has ended. */
export function useCopyRunEnd(projectId: string, ended: () => void): void {
  const { runs } = useCopyRuns(projectId)
  const working = runs.filter(isKeepRunWorking).map(({ id }) => id).join()
  const before = useRef(working)
  const call = useRef(ended)
  useEffect(() => {
    call.current = ended
  })
  useEffect(() => {
    const now = new Set(working.split(','))
    if (before.current && before.current.split(',').some((id) => !now.has(id))) call.current()
    before.current = working
  }, [working])
}

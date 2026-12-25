'use client'

import { useCallback } from 'react'
import { create } from 'zustand'
import { sameElement } from '../lib/plan-labels'

const NONE: ReadonlySet<string> = new Set()

const usePointedStore = create<{ changeId: string | null; guids: ReadonlySet<string> }>(() => ({
  changeId: null,
  guids: NONE,
}))

/** The elements the pointer rests on. Only the drawing on the card marks them; the CAD program hears of a press alone. */
export const usePointed = (changeId: string): ReadonlySet<string> =>
  usePointedStore((state) => (state.changeId === changeId ? state.guids : NONE))

export function usePointAt(changeId: string): (guids: readonly string[]) => void {
  return useCallback(
    (guids) => {
      if (guids.length > 0) usePointedStore.setState({ changeId, guids: new Set(guids.map(sameElement)) })
      else if (usePointedStore.getState().changeId === changeId)
        usePointedStore.setState({ changeId: null, guids: NONE })
    },
    [changeId]
  )
}

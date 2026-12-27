'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import type { ChangeOnCard } from '../lib/change-decision'

/** The changes an answer prepared that no longer wait: carried out, closed, replaced or undone. */
interface MovedOn {
  changes: Readonly<Record<string, true>>
  mark: (id: string, movedOn: boolean) => void
}

export const useMovedOn = create<MovedOn>()((set) => ({
  changes: {},
  mark: (id, movedOn) =>
    set((state) => {
      if (Boolean(state.changes[id]) === movedOn) return state
      const { [id]: _, ...rest } = state.changes
      return { changes: movedOn ? { ...rest, [id]: true } : rest }
    }),
}))

export const resetMovedOn = (): void => useMovedOn.setState({ changes: {} })

export const changeMovedOn = ({ status, revertedBy }: Pick<ChangeOnCard, 'status' | 'revertedBy'>): boolean =>
  status !== 'previewed' || revertedBy !== null

export function useMarkMovedOn(id: string | null, movedOn: boolean): void {
  const mark = useMovedOn((state) => state.mark)
  useEffect(() => {
    if (id) mark(id, movedOn)
  }, [mark, id, movedOn])
}

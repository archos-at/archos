'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import type { CadShownView } from '@/lib/cad/wire'
import type { ChangeOnCard } from '../lib/change-decision'

/** What an answer put in the model that has since moved on: a change no longer waiting, a highlight no longer standing. */
interface MovedOn {
  changes: Readonly<Record<string, true>>
  highlights: Readonly<Record<string, true>>
  mark: (kind: 'changes' | 'highlights', id: string, movedOn: boolean) => void
}

export const useMovedOn = create<MovedOn>()((set) => ({
  changes: {},
  highlights: {},
  mark: (kind, id, movedOn) =>
    set((state) => {
      if (Boolean(state[kind][id]) === movedOn) return state
      const { [id]: _, ...rest } = state[kind]
      return { [kind]: movedOn ? { ...rest, [id]: true } : rest }
    }),
}))

export const resetMovedOn = (): void => useMovedOn.setState({ changes: {}, highlights: {} })

export const changeMovedOn = ({ status, revertedBy }: Pick<ChangeOnCard, 'status' | 'revertedBy'>): boolean =>
  status !== 'previewed' || revertedBy !== null

export const highlightMovedOn = ({ elements, showing, paintedNothing }: Pick<CadShownView, 'elements' | 'showing' | 'paintedNothing'>): boolean =>
  elements > 0 && !showing && !paintedNothing

export function useMarkMovedOn(kind: 'changes' | 'highlights', id: string | null, movedOn: boolean): void {
  const mark = useMovedOn((state) => state.mark)
  useEffect(() => {
    if (id) mark(kind, id, movedOn)
  }, [mark, kind, id, movedOn])
}

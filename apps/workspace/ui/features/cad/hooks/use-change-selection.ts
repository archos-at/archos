'use client'

import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import type { CadChangeRow } from '@/lib/cad/wire'
import {
  canTakeOut,
  keptRows,
  staysAtFirst,
  type ChangeOnCard,
} from '../lib/change-decision'
import { summarize } from '../lib/change-table'

const NONE: readonly string[] = []
const NO_ROWS: readonly CadChangeRow[] = []

/** Kept outside the card: one that scrolls away and comes back must not take elements in again. */
export const useTakenOutStore = create<{ byChange: Readonly<Record<string, readonly string[]>> }>(
  () => ({ byChange: {} })
)

export interface ChangeSelection {
  without: ReadonlySet<string>
  kept: CadChangeRow[]
  elements: number
  takenOut: number
  set: (rows: readonly CadChangeRow[], ticked: boolean) => void
  restore: () => void
}

export function useChangeSelection(
  changeId: string,
  change: ChangeOnCard | null
): ChangeSelection {
  const rows = change?.changes ?? NO_ROWS
  const atFirst = useMemo(() => (change ? staysAtFirst(change) : NONE), [change])
  const out = useTakenOutStore((state) => state.byChange[changeId]) ?? atFirst
  const write = useCallback(
    (next: readonly string[]) =>
      useTakenOutStore.setState(({ byChange }) => ({
        byChange: { ...byChange, [changeId]: next },
      })),
    [changeId]
  )
  return useMemo(() => {
    const without = new Set(out)
    const kept = keptRows(rows, without)
    return {
      without,
      kept,
      elements: summarize(kept).elements,
      takenOut: without.size,
      set: (chosen, ticked) => {
        const next = new Set(useTakenOutStore.getState().byChange[changeId] ?? atFirst)
        for (const { guid } of chosen.filter(canTakeOut)) {
          if (ticked) next.delete(guid)
          else next.add(guid)
        }
        write([...next])
      },
      restore: () => write(NONE),
    }
  }, [atFirst, changeId, out, rows, write])
}

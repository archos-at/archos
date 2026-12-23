'use client'

import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { countedRows, elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import {
  canTakeOut,
  keptRows,
  type ChangeOnCard,
} from '../lib/change-decision'

const NONE: readonly string[] = []
const NO_ROWS: readonly CadChangeRow[] = []

/** Kept outside the card: one that scrolls away and comes back must not take elements in again. */
export const useTakenOutStore = create<{ byChange: Readonly<Record<string, readonly string[]>> }>(
  () => ({ byChange: {} })
)

export interface ChangeSelection {
  without: ReadonlySet<string>
  kept: CadChangeRow[]
  /** The rows of the kept ones that the number counts, which say what the elements are. */
  counted: CadChangeRow[]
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
  const out = useTakenOutStore((state) => state.byChange[changeId]) ?? NONE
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
      counted: countedRows(kept),
      elements: elementsIn(kept),
      takenOut: without.size,
      set: (chosen, ticked) => {
        const next = new Set(useTakenOutStore.getState().byChange[changeId] ?? NONE)
        for (const { guid } of chosen.filter(canTakeOut)) {
          if (ticked) next.delete(guid)
          else next.add(guid)
        }
        write([...next])
      },
      restore: () => write(NONE),
    }
  }, [changeId, out, rows, write])
}

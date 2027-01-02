'use client'

import { useLayoutEffect } from 'react'
import { create } from 'zustand'
import type { ChangeOnCard } from '../lib/change-decision'

/** The changes an answer prepared that no longer wait: carried out, closed, replaced or undone. */
interface MovedOn {
  changes: Readonly<Record<string, true>>
  /** Their button is still pressed: until the card turns, nothing beside it may. */
  pressed: Readonly<Record<string, true>>
  mark: (id: string, movedOn: boolean) => void
  press: (id: string, isPressed: boolean) => void
}

const marked = (all: Readonly<Record<string, true>>, id: string, isMarked: boolean): Readonly<Record<string, true>> => {
  if (Boolean(all[id]) === isMarked) return all
  const { [id]: _, ...rest } = all
  return isMarked ? { ...rest, [id]: true } : rest
}

export const useMovedOn = create<MovedOn>()((set) => ({
  changes: {},
  pressed: {},
  mark: (id, movedOn) => set(({ changes }) => ({ changes: marked(changes, id, movedOn) })),
  press: (id, isPressed) => set(({ pressed }) => ({ pressed: marked(pressed, id, isPressed) })),
}))

export const resetMovedOn = (): void => useMovedOn.setState({ changes: {}, pressed: {} })

export const changeMovedOn = ({ status, revertedBy }: Pick<ChangeOnCard, 'status' | 'revertedBy'>): boolean =>
  status !== 'previewed' || revertedBy !== null

export function useMarkMovedOn(id: string | null, movedOn: boolean): void {
  const mark = useMovedOn((state) => state.mark)
  useLayoutEffect(() => {
    if (id) mark(id, movedOn)
  }, [mark, id, movedOn])
}

export function useMarkPressed(id: string, isPressed: boolean): void {
  const press = useMovedOn((state) => state.press)
  useLayoutEffect(() => {
    press(id, isPressed)
    return () => press(id, false)
  }, [press, id, isPressed])
}

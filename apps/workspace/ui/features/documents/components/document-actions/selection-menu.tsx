'use client'

import { createContext, useCallback, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import type { SelectionKey } from '../../lib/selection-key'

export interface DocumentSelectionMenu {
  ids: ReadonlySet<SelectionKey>
  entries: readonly ActionMenuEntry[]
}

interface SelectionMenuStore {
  get: () => DocumentSelectionMenu | null
  set: (menu: DocumentSelectionMenu | null) => void
  subscribe: (listener: () => void) => () => void
}

function createSelectionMenuStore(menu: DocumentSelectionMenu | null): SelectionMenuStore {
  let current = menu
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set: (next) => {
      if (next === current) return
      current = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const NOTHING_SELECTED = createSelectionMenuStore(null)
const SelectionMenuContext = createContext<SelectionMenuStore>(NOTHING_SELECTED)

export function SelectionMenuProvider({ menu, children }: { menu: DocumentSelectionMenu | null; children: ReactNode }): ReactNode {
  const [store] = useState(() => createSelectionMenuStore(menu))
  useLayoutEffect(() => store.set(menu), [store, menu])
  return <SelectionMenuContext.Provider value={store}>{children}</SelectionMenuContext.Provider>
}

const isMany = (menu: DocumentSelectionMenu | null): menu is DocumentSelectionMenu => (menu?.ids.size ?? 0) > 1

export interface SelectionMenuOfObject {
  entries: readonly ActionMenuEntry[] | null
  isManySelected: () => boolean
}

/** One object's part of the selection: ticking another object does not draw this one again. */
export function useSelectionMenuOf(key: SelectionKey): SelectionMenuOfObject {
  const store = useContext(SelectionMenuContext)
  const entriesOfObject = (): readonly ActionMenuEntry[] | null => {
    const menu = store.get()
    return isMany(menu) && menu.ids.has(key) ? menu.entries : null
  }
  const entries = useSyncExternalStore(store.subscribe, entriesOfObject, entriesOfObject)
  const isManySelected = useCallback(() => isMany(store.get()), [store])
  return { entries, isManySelected }
}

'use client'

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'

export const ROVING_ITEM = 'data-roving-item'

export type RovingLayout = 'rows' | 'grid'

type Listener = () => void

export interface RovingStore {
  get: () => string | null
  set: (key: string | null) => void
  subscribe: (listener: Listener) => () => void
}

function createRovingStore(): RovingStore {
  let active: string | null = null
  const listeners = new Set<Listener>()
  return {
    get: () => active,
    set: (key) => {
      if (key === active) return
      active = key
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const RovingFocusContext = createContext<RovingStore | null>(null)

export const rovingKey = (kind: 'file' | 'folder', id: string): string => `${kind}:${id}`

export function rovingItems(root: ParentNode | null | undefined): HTMLElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLElement>(`[${ROVING_ITEM}]`)) : []
}

export function findRovingItem(key: string, root: ParentNode = document): HTMLElement | null {
  return rovingItems(root).find((item) => item.getAttribute(ROVING_ITEM) === key) ?? null
}

export function isRovingItem(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.hasAttribute(ROVING_ITEM)
}

function verticalNeighbour(items: readonly HTMLElement[], from: HTMLElement, direction: 1 | -1): HTMLElement {
  const origin = from.getBoundingClientRect()
  const centre = origin.left + origin.width / 2
  let best = from
  let bestRow = Number.POSITIVE_INFINITY
  let bestOffset = Number.POSITIVE_INFINITY
  for (const item of items) {
    const box = item.getBoundingClientRect()
    const rowDistance = (box.top - origin.top) * direction
    if (rowDistance < 1) continue
    const offset = Math.abs(box.left + box.width / 2 - centre)
    const sameRow = Math.abs(rowDistance - bestRow) < 1
    if ((!sameRow && rowDistance < bestRow) || (sameRow && offset < bestOffset)) {
      best = item
      bestRow = rowDistance
      bestOffset = offset
    }
  }
  return best
}

export function rovingTarget(
  items: readonly HTMLElement[],
  from: HTMLElement,
  key: string,
  layout: RovingLayout
): HTMLElement | null {
  const index = items.indexOf(from)
  if (index === -1 || items.length === 0) return null
  const back = layout === 'grid' ? 'ArrowLeft' : 'ArrowUp'
  const forward = layout === 'grid' ? 'ArrowRight' : 'ArrowDown'
  if (key === 'Home') return items[0] ?? null
  if (key === 'End') return items[items.length - 1] ?? null
  if (key === back) return items[Math.max(0, index - 1)] ?? null
  if (key === forward) return items[Math.min(items.length - 1, index + 1)] ?? null
  if (layout === 'grid' && (key === 'ArrowDown' || key === 'ArrowUp')) {
    return verticalNeighbour(items, from, key === 'ArrowDown' ? 1 : -1)
  }
  return null
}

export function useRovingArea<T extends HTMLElement>(
  layout: RovingLayout,
  onMoved?: (from: HTMLElement, to: HTMLElement) => void
) {
  const ref = useRef<T>(null)
  const [store] = useState(createRovingStore)

  useLayoutEffect(() => {
    const keys = rovingItems(ref.current).map((item) => item.getAttribute(ROVING_ITEM))
    const active = store.get()
    if (active === null || !keys.includes(active)) store.set(keys[0] ?? null)
  })

  const onKeyDown = useCallback(
    (event: KeyboardEvent<T>) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return
      if (event.shiftKey && !event.key.startsWith('Arrow')) return
      const from = event.target
      if (!isRovingItem(from)) return
      const target = rovingTarget(rovingItems(ref.current), from, event.key, layout)
      if (!target) return
      event.preventDefault()
      target.focus()
      if (target !== from && !event.shiftKey) onMoved?.(from, target)
    },
    [layout, onMoved]
  )

  return { ref, store, onKeyDown }
}

const noSubscribe = (): (() => void) => () => undefined

export interface RovingItemProps {
  [ROVING_ITEM]: string
  tabIndex: number
  onFocus: () => void
}

export function useRovingItem(key: string): RovingItemProps | undefined {
  const store = useContext(RovingFocusContext)
  const isStop = useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    () => store?.get() === key,
    () => false
  )
  if (!store) return undefined
  return { [ROVING_ITEM]: key, tabIndex: isStop ? 0 : -1, onFocus: () => store.set(key) }
}

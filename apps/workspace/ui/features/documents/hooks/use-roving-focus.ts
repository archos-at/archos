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
export const ROVING_NAME = 'data-roving-name'
export const TYPE_AHEAD_MS = 800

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

/** Where the tab stop goes when the item that had it leaves the list: to the one that takes its place. In another list it starts at the top. */
export function stopAfterRemoval(before: readonly (string | null)[], keys: readonly (string | null)[], active: string | null): number {
  const sameList = keys.some((key) => before.includes(key))
  return sameList ? Math.max(0, Math.min(before.indexOf(active), keys.length - 1)) : 0
}

function focusIfLost(item: HTMLElement | undefined): void {
  if (item && (document.activeElement === null || document.activeElement === document.body)) item.focus({ preventScroll: true })
}

export function useRovingArea<T extends HTMLElement>(
  layout: RovingLayout,
  onMoved?: (from: HTMLElement, to: HTMLElement) => void
) {
  const ref = useRef<T>(null)
  const typed = useRef({ text: '', at: 0 })
  const [store] = useState(createRovingStore)

  const listed = useRef<readonly (string | null)[]>([])

  useLayoutEffect(() => {
    const items = rovingItems(ref.current)
    const keys = items.map((item) => item.getAttribute(ROVING_ITEM))
    const before = listed.current
    listed.current = keys
    const active = store.get()
    if (active !== null && keys.includes(active)) return
    const next = stopAfterRemoval(before, keys, active)
    store.set(keys[next] ?? null)
    if (active !== null && before.includes(active) && keys.some((key) => before.includes(key))) focusIfLost(items[next])
  })

  const onKeyDown = useCallback(
    (event: KeyboardEvent<T>) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return
      const from = event.target
      if (!isRovingItem(from)) return
      if (event.key.length === 1 && (event.key !== ' ' || typed.current.text !== '')) {
        const now = Date.now()
        const text = (now - typed.current.at < TYPE_AHEAD_MS ? typed.current.text : '') + event.key
        typed.current = { text, at: now }
        const found = typeAheadTarget(rovingItems(ref.current), from, text)
        if (!found) return
        event.preventDefault()
        found.focus()
        return
      }
      if (event.shiftKey && !event.key.startsWith('Arrow')) return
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
  [ROVING_NAME]?: string
  tabIndex: number
  onFocus: () => void
}

export function typeAheadTarget(items: readonly HTMLElement[], from: HTMLElement, typed: string): HTMLElement | null {
  const wanted = typed.toLocaleLowerCase()
  const start = items.indexOf(from)
  const named = (item: HTMLElement) => (item.getAttribute(ROVING_NAME) ?? '').toLocaleLowerCase().startsWith(wanted)
  const order = [...items.slice(start + (typed.length === 1 ? 1 : 0)), ...items.slice(0, start + (typed.length === 1 ? 1 : 0))]
  return order.find(named) ?? null
}

export function useRovingItem(key: string, name?: string): RovingItemProps | undefined {
  const store = useContext(RovingFocusContext)
  const isStop = useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    () => store?.get() === key,
    () => false
  )
  if (!store) return undefined
  return { [ROVING_ITEM]: key, ...(name ? { [ROVING_NAME]: name } : {}), tabIndex: isStop ? 0 : -1, onFocus: () => store.set(key) }
}

export interface RovingStopProps {
  tabIndex: number
  onFocus: () => void
}

export function useRovingStop(key: string): RovingStopProps | undefined {
  const item = useRovingItem(key)
  return item && { tabIndex: item.tabIndex, onFocus: item.onFocus }
}

'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { documentKey, isSelectionKey, type SelectionKey } from '../lib/selection-key'

export interface GestureSelection {
  active: boolean
  selectedKeys: ReadonlySet<SelectionKey>
  onReplace: (keys: readonly SelectionKey[]) => void
  onClear?: () => void
  onSelectAll?: () => void
  onDelete?: () => void
  onCut?: (keys: readonly SelectionKey[]) => void
  onCopy?: (keys: readonly SelectionKey[]) => void
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

const ITEM = '[data-select-key]'
const NOT_A_START = `${ITEM}, button, a, input, textarea, select, label, [role="menuitem"], [role="radio"], [draggable="true"]`
const LASSO_THRESHOLD_PX = 5
const LASSO_RADIUS_PX = 6
const EDGE_PX = 40
const SCROLL_STEP_PX = 14

function itemsIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(ITEM))
}

function keyOf(element: Element | null | undefined): SelectionKey | null {
  const key = element?.closest<HTMLElement>(ITEM)?.dataset.selectKey
  return isSelectionKey(key) ? key : null
}

function keysIn(items: readonly HTMLElement[]): SelectionKey[] {
  return items.map((item) => keyOf(item)).filter((key): key is SelectionKey => key !== null)
}

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return node
  }
  return null
}

export function rangeBetween<T extends string>(ordered: readonly T[], from: T, to: T): T[] {
  const a = ordered.indexOf(from)
  const b = ordered.indexOf(to)
  if (a === -1 || b === -1) return [to]
  return ordered.slice(Math.min(a, b), Math.max(a, b) + 1)
}

export function typingInto(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function union(base: ReadonlySet<SelectionKey>, more: readonly SelectionKey[]): SelectionKey[] {
  return [...new Set([...base, ...more])]
}

function clipboardAction(key: string, selection: GestureSelection): ((keys: readonly SelectionKey[]) => void) | null {
  const letter = key.toLowerCase()
  if (letter === 'x') return selection.onCut ?? null
  if (letter !== 'c' || !selection.onCopy) return null
  return window.getSelection()?.isCollapsed === false ? null : selection.onCopy
}

export function useSelectionGestures(selection: GestureSelection | undefined, openId: string | null) {
  const ref = useRef<HTMLDivElement>(null)
  const anchor = useRef<SelectionKey | null>(null)
  const keyRange = useRef<{ start: SelectionKey; base: ReadonlySet<SelectionKey> } | null>(null)
  const swallowClick = useRef(false)
  const stopDrag = useRef<(() => void) | null>(null)
  const [box, setBox] = useState<Box | null>(null)

  useEffect(() => () => stopDrag.current?.(), [])
  useEffect(() => {
    if (selection && !selection.active) {
      anchor.current = null
      keyRange.current = null
    }
  }, [selection])

  const onMouseDownCapture = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (selection && event.shiftKey && event.target instanceof Element && keyOf(event.target)) event.preventDefault()
    },
    [selection]
  )

  const onClickCapture = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      keyRange.current = null
      if (swallowClick.current) {
        swallowClick.current = false
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const root = ref.current
      if (!selection || !root || !(event.target instanceof Element)) return
      const id = keyOf(event.target)
      if (!id) return
      const additive = event.metaKey || event.ctrlKey
      if (!event.shiftKey && !additive) {
        if (selection.active) anchor.current = id
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const opened = openId ? documentKey(openId) : null
      const base = selection.active ? selection.selectedKeys : new Set<SelectionKey>(opened && opened !== id ? [opened] : [])
      if (event.shiftKey) {
        const from = anchor.current ?? opened
        const ordered = keysIn(itemsIn(root))
        selection.onReplace(union(base, from ? rangeBetween(ordered, from, id) : [id]))
      } else {
        const next = new Set(base)
        if (!next.delete(id)) next.add(id)
        selection.onReplace([...next])
      }
      anchor.current = id
    },
    [selection, openId]
  )

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const root = ref.current
      if (!selection || !root || event.pointerType !== 'mouse' || event.button !== 0) return
      if (!(event.target instanceof Element) || event.target.closest(NOT_A_START)) return
      const scroller = scrollParentOf(root)
      const base = event.shiftKey || event.metaKey || event.ctrlKey ? new Set(selection.selectedKeys) : new Set<SelectionKey>()
      const startX = event.clientX
      const startY = event.clientY + (scroller?.scrollTop ?? 0)
      let pointer = { x: event.clientX, y: event.clientY }
      let dragging = false
      let frame = 0

      const update = () => {
        const scrollTop = scroller?.scrollTop ?? 0
        const top = Math.min(startY - scrollTop, pointer.y)
        const next: Box = {
          left: Math.min(startX, pointer.x),
          top,
          width: Math.abs(pointer.x - startX),
          height: Math.abs(pointer.y - (startY - scrollTop)),
        }
        setBox(next)
        const hits = keysIn(
          itemsIn(root).filter((item) => {
            const r = item.getBoundingClientRect()
            return r.right >= next.left && r.left <= next.left + next.width && r.bottom >= next.top && r.top <= next.top + next.height
          })
        )
        selection.onReplace(union(base, hits))
      }

      const tick = () => {
        frame = 0
        if (!dragging || !scroller) return
        const bounds = scroller.getBoundingClientRect()
        const step =
          pointer.y < bounds.top + EDGE_PX ? -SCROLL_STEP_PX : pointer.y > bounds.bottom - EDGE_PX ? SCROLL_STEP_PX : 0
        if (step === 0) return
        scroller.scrollTop += step
        update()
        frame = requestAnimationFrame(tick)
      }

      const move = (moveEvent: globalThis.PointerEvent) => {
        pointer = { x: moveEvent.clientX, y: moveEvent.clientY }
        if (!dragging) {
          if (Math.hypot(pointer.x - startX, pointer.y - event.clientY) < LASSO_THRESHOLD_PX) return
          dragging = true
          document.getSelection()?.removeAllRanges()
          document.body.style.userSelect = 'none'
        }
        moveEvent.preventDefault()
        update()
        if (!frame) frame = requestAnimationFrame(tick)
      }

      const stop = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', stop)
        if (frame) cancelAnimationFrame(frame)
        document.body.style.userSelect = ''
        setBox(null)
        stopDrag.current = null
      }

      const up = (upEvent: globalThis.PointerEvent) => {
        if (dragging && upEvent.target instanceof Node && root.contains(upEvent.target)) swallowClick.current = true
        const clickedEmpty = !dragging && !event.shiftKey && !event.metaKey && !event.ctrlKey
        stop()
        if (clickedEmpty && selection.active) selection.onClear?.()
      }

      stopDrag.current?.()
      stopDrag.current = stop
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', stop)
    },
    [selection]
  )

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const root = ref.current
      if (!selection || !root || typingInto(event.target)) return
      if (!(event.target instanceof Node) || !root.contains(event.target)) return
      if (!event.shiftKey) keyRange.current = null
      if (event.shiftKey && event.key.startsWith('Arrow') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const from = keyOf(event.target instanceof Element ? event.target.closest(ITEM) : null)
        const to = keyOf(document.activeElement?.closest(ITEM))
        if (!from || !to || from === to) return
        if (!keyRange.current) {
          keyRange.current = { start: from, base: new Set(selection.active ? selection.selectedKeys : []) }
        }
        const { start, base } = keyRange.current
        selection.onReplace(union(base, rangeBetween(keysIn(itemsIn(root)), start, to)))
        return
      }
      if (event.defaultPrevented) return
      if (event.key === 'Escape' && selection.active && selection.onClear) {
        event.preventDefault()
        selection.onClear()
        return
      }
      const deleting = event.key === 'Delete' || (event.metaKey && event.key === 'Backspace')
      if (deleting && selection.active && selection.selectedKeys.size > 1 && selection.onDelete) {
        event.preventDefault()
        selection.onDelete()
        return
      }
      const clip = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey ? clipboardAction(event.key, selection) : null
      if (clip) {
        const focused = keyOf(event.target instanceof Element ? event.target.closest(ITEM) : null)
        const keys = selection.active && selection.selectedKeys.size > 0
          ? keysIn(itemsIn(root)).filter((key) => selection.selectedKeys.has(key))
          : focused ? [focused] : []
        if (keys.length === 0) return
        event.preventDefault()
        clip(keys)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        const all = keysIn(itemsIn(root))
        if (all.length === 0) return
        event.preventDefault()
        if (selection.onSelectAll) selection.onSelectAll()
        else selection.onReplace(all)
      }
    },
    [selection]
  )

  const overlay: ReactNode = box ? (
    <svg
      aria-hidden
      data-testid="selection-lasso"
      className="pointer-events-none fixed z-50 overflow-visible"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      <rect
        x={0.75}
        y={0.75}
        width={Math.max(0, box.width - 1.5)}
        height={Math.max(0, box.height - 1.5)}
        rx={LASSO_RADIUS_PX}
        className="fill-foreground/[0.04] stroke-foreground/55"
        strokeWidth={1.5}
        strokeDasharray="5 4"
        strokeLinecap="round"
      />
    </svg>
  ) : null

  return { ref, handlers: { onMouseDownCapture, onClickCapture, onPointerDown, onKeyDown }, overlay }
}

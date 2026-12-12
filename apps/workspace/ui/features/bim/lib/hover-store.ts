import type { ViewerHover } from '../components/ifc-viewer-canvas-contract'
import type { BimViewerElement } from './model-index'

type Point = { x: number; y: number }

export interface HoverStore {
  set: (hover: ViewerHover | null) => void
  clear: () => void
  element: () => BimViewerElement | null
  last: () => ViewerHover | null
  subscribe: (listener: () => void) => () => void
  follow: (listener: (at: Point | null) => void) => () => void
}

export function createHoverStore(): HoverStore {
  let current: ViewerHover | null = null
  let last: ViewerHover | null = null
  const listeners = new Set<() => void>()
  const followers = new Set<(at: Point | null) => void>()
  const set = (hover: ViewerHover | null): void => {
    const changed = (hover?.element.globalId ?? null) !== (current?.element.globalId ?? null)
    current = hover
    if (hover) last = hover
    for (const follower of followers) follower(hover ? { x: hover.x, y: hover.y } : null)
    if (changed) for (const listener of listeners) listener()
  }
  return {
    set,
    clear: () => {
      last = null
      set(null)
    },
    element: () => current?.element ?? null,
    last: () => last,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    follow: (follower) => {
      followers.add(follower)
      return () => {
        followers.delete(follower)
      }
    },
  }
}

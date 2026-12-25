import { useSyncExternalStore } from 'react'

export type Renderer = typeof import('./react-catalog')

let renderer: Renderer | 'failed' | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  void import('./react-catalog')
    .then((loaded) => {
      renderer = loaded
    })
    .catch((error: unknown) => {
      console.warn('[A2UI] renderer failed to load; drawing cards directly', error)
      renderer = 'failed'
    })
    .finally(() => listeners.forEach((listener) => listener()))
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null until the chunk arrives. A spec gets it loaded from the start (config/test-runner/setup.ts). */
export const useRenderer = (): Renderer | 'failed' | null => useSyncExternalStore(subscribe, () => renderer, () => null)

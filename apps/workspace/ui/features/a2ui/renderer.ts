import { useSyncExternalStore } from 'react'
import { createListeners } from '@/shared/utils/listeners'

export type Renderer = typeof import('./react-catalog')

let renderer: Renderer | 'failed' | null = null
const { subscribe, emit } = createListeners()
if (typeof window !== 'undefined') {
  void import('./react-catalog')
    .then((loaded) => {
      renderer = loaded
    })
    .catch((error: unknown) => {
      console.warn('[A2UI] renderer failed to load; drawing cards directly', error)
      renderer = 'failed'
    })
    .finally(() => emit())
}

/** Null until the chunk arrives. A spec gets it loaded from the start (config/test-runner/setup.ts). */
export const useRenderer = (): Renderer | 'failed' | null => useSyncExternalStore(subscribe, () => renderer, () => null)

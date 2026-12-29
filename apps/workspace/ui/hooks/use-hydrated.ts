'use client'

import { startTransition, useCallback, useState, useSyncExternalStore } from 'react'

const subscribeToNothing = (): (() => void) => () => {}

/** False on the server and through hydration, true from the first client render after it. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToNothing, () => true, () => false)
}

/** For what a component measures as it mounts: where it came with the server's HTML, the change waits instead of throwing away a page still hydrating. */
export function useUpdateThatKeepsServerPage(): (update: () => void) => void {
  const hydrated = useHydrated()
  const [cameFromServer] = useState(!hydrated)
  return useCallback((update) => (cameFromServer ? startTransition(update) : update()), [cameFromServer])
}

import { useSyncExternalStore } from 'react'
import { entersNewlineByDefault, TOUCH_ONLY_QUERY } from '../lib/composer-newline'

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia?.(TOUCH_ONLY_QUERY)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

export function useEnterSends(): boolean {
  return useSyncExternalStore(subscribe, () => !entersNewlineByDefault(), () => true)
}

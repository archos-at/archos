'use client'

import { useSyncExternalStore } from 'react'

import { PHONE_ON_ITS_SIDE_QUERY, PHONE_QUERY } from './phone-on-its-side'

export { PHONE_ON_ITS_SIDE_QUERY, PHONE_QUERY }

export const MOBILE_LAYOUT_QUERY = `(width < 48rem), ${PHONE_ON_ITS_SIDE_QUERY}`

const subscribe = (onStoreChange: () => void): (() => void) => {
  const mql = window.matchMedia(MOBILE_LAYOUT_QUERY)
  mql.addEventListener('change', onStoreChange)
  return () => mql.removeEventListener('change', onStoreChange)
}

const getSnapshot = (): boolean => window.matchMedia(MOBILE_LAYOUT_QUERY).matches

const getServerSnapshot = (): boolean => false

export const isMobileLayoutNow = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && getSnapshot()

export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

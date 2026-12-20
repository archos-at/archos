'use client'

import { useMemo, useSyncExternalStore, type RefObject } from 'react'
import type { HtmlViewAppearance, HtmlViewTheme } from '@/lib/html-views/protocol'
import { htmlViewTheme } from '@/lib/html-views/theme'
import { readAppColors } from './read-app-colors'

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true })
  return () => observer.disconnect()
}

const getServerSnapshot = (): HtmlViewAppearance | null => null

export function useHtmlViewTheme(scope: RefObject<Element | null>, forced?: HtmlViewAppearance): HtmlViewTheme | null {
  const appearance = useSyncExternalStore(
    subscribe,
    (): HtmlViewAppearance | null => {
      const element = scope.current
      if (!element) return null
      return forced ?? (element.closest('.dark') ? 'dark' : 'light')
    },
    getServerSnapshot,
  )
  return useMemo(
    () => (appearance && scope.current ? htmlViewTheme(readAppColors(appearance, scope.current), appearance) : null),
    [appearance, scope],
  )
}

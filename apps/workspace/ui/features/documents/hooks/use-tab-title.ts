'use client'

import { useLayoutEffect } from 'react'
import { PRODUCT_NAME } from '@/lib/brand'

/** Names the browser's tab after what is open, and gives the place its name back afterwards. */
export function useTabTitle(name: string | null, projectName: string | null = null): void {
  useLayoutEffect(() => {
    if (name === null) return
    const wanted = `${projectName ? `${projectName} · ` : ''}${name} — ${PRODUCT_NAME}`.replace(/\s+/g, ' ').trim()
    let place = document.title
    const show = (): void => {
      if (document.title === wanted) return
      place = document.title
      document.title = wanted
    }
    show()
    const observer = new MutationObserver(show)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      if (document.title === wanted) document.title = place
    }
  }, [name, projectName])
}

'use client'

import { useInsertionEffect } from 'react'

function alreadyPainted(): boolean {
  return performance.getEntriesByType('paint').length > 0
}

/** Marks the document once the page a visit opens with has been painted; what lands in a `page-slot` from then on fades in. */
export function PageArrivals(): null {
  useInsertionEffect(() => {
    const mark = (): void => {
      document.documentElement.dataset.painted = ''
    }
    if (alreadyPainted()) return mark()
    const painted = requestAnimationFrame(mark)
    return () => cancelAnimationFrame(painted)
  }, [])
  return null
}

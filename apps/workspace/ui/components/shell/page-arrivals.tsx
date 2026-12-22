'use client'

import { useLayoutEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

/** Marks the document once the person has left the page the visit opened with; from then on what lands in a `page-slot` fades in. */
export function PageArrivals(): null {
  const pathname = usePathname()
  const [openedWith] = useState(pathname)
  useLayoutEffect(() => {
    if (pathname !== openedWith) document.documentElement.dataset.navigated = ''
  }, [pathname, openedWith])
  return null
}

'use client'

import { useCallback, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { DECISION_PARAM, decisionsHref } from '@/lib/project-decisions/wire'

export const FOLDER_PARAM = 'folder'

interface Place {
  folder: string | null
  opened: string | null
}

export interface DecisionPlace extends Place {
  openFolder: (folder: string | null) => void
  /** Opening a sentence changes the address and adds no step to go back through. */
  show: (decisionId: string | null, folder: string | null) => void
}

export function usePlace(projectId: string): DecisionPlace {
  const pathname = usePathname() ?? decisionsHref(projectId)
  const params = useSearchParams()
  const linked = JSON.stringify([params?.get(FOLDER_PARAM) ?? null, params?.get(DECISION_PARAM) ?? null])
  const [seen, setSeen] = useState(linked)
  const [place, setPlace] = useState<Place>(() => placeOf(linked))
  if (linked !== seen) {
    setSeen(linked)
    setPlace(placeOf(linked))
  }
  const go = useCallback(
    (next: Place, step: 'pushState' | 'replaceState') => {
      setPlace(next)
      const query = new URLSearchParams()
      if (next.folder !== null) query.set(FOLDER_PARAM, next.folder)
      if (next.opened !== null) query.set(DECISION_PARAM, next.opened)
      window.history[step](null, '', query.size > 0 ? `${pathname}?${query.toString()}` : pathname)
    },
    [pathname]
  )
  const openFolder = useCallback((folder: string | null) => go({ folder, opened: null }, 'pushState'), [go])
  const show = useCallback((opened: string | null, folder: string | null) => go({ folder, opened }, 'replaceState'), [go])
  return { ...place, openFolder, show }
}

const placeOf = (linked: string): Place => {
  const [folder, opened] = JSON.parse(linked) as [string | null, string | null]
  return { folder, opened }
}

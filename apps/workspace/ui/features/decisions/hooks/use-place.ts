'use client'

import { useCallback, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { DECISION_PARAM, decisionHref, decisionsHref } from '@/lib/project-decisions/href'
import type { DecisionView } from '@/lib/project-decisions/view'

type Named = Pick<DecisionView, 'id' | 'number' | 'folder'>

interface Place {
  folder: string | null
  /** The number in the address, or the id of a link that knows no number. */
  opened: string | null
}

export interface DecisionPlace extends Place {
  openFolder: (folder: string | null) => void
  /** An opened decision is a page: going back leads to where it was opened. */
  show: (decision: Named | null, folder: string | null) => void
}

export const leadsTo = (opened: string | null, { id, number }: Named): boolean => opened !== null && (opened === id || opened === String(number))

const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** `/Fenster/12`: the number decides which one opens, so the address outlives the name of the folder. */
export function placeOf(base: string, address: string): Place {
  const [pathname, search = ''] = address.split('?')
  const parts = pathname.startsWith(`${base}/`) ? pathname.slice(base.length).split('/').filter(Boolean).map(decoded) : []
  const last = parts.at(-1)
  const number = last !== undefined && /^\d+$/.test(last) ? last : null
  return { folder: parts.find((part) => part !== number) ?? null, opened: number ?? new URLSearchParams(search).get(DECISION_PARAM) }
}

export function usePlace(projectId: string): DecisionPlace {
  const base = decisionsHref(projectId)
  const linked = `${usePathname() ?? base}?${useSearchParams()?.toString() ?? ''}`
  const [seen, setSeen] = useState(linked)
  const [address, setAddress] = useState(linked)
  if (linked !== seen) {
    setSeen(linked)
    setAddress(linked)
  }
  const go = useCallback((next: string, step: 'pushState' | 'replaceState') => {
    setAddress(next)
    window.history[step](null, '', next)
  }, [])
  const folderHref = useCallback((folder: string | null) => (folder === null ? base : `${base}/${encodeURIComponent(folder)}`), [base])
  const openFolder = useCallback((folder: string | null) => go(folderHref(folder), 'pushState'), [go, folderHref])
  const show = useCallback(
    (decision: Named | null, folder: string | null) => {
      const next = decision ? decisionHref(projectId, decision) : folderHref(folder)
      go(next, decision && next !== window.location.pathname ? 'pushState' : 'replaceState')
    },
    [go, folderHref, projectId]
  )
  return { ...placeOf(base, address), openFolder, show }
}

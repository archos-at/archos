'use client'

import { useCallback, useState } from 'react'
import { usePathname } from 'next/navigation'
import { listServerFiles, type ServerEntry, type ServerListing } from '@/adapters/api/file-server-client'
import { folderHref, folderOfAddress } from '../lib/address'
import { useLoaded, type Loaded } from './use-loaded'

/** The folder in the address. Opening one is a step in the history, so going back leads out of it again. */
export function useServerAddress(projectId: string): { path: string; open: (path: string) => void } {
  const linked = usePathname() ?? ''
  const [seen, setSeen] = useState(linked)
  const [address, setAddress] = useState(linked)
  if (linked !== seen) {
    setSeen(linked)
    setAddress(linked)
  }
  const open = useCallback(
    (path: string): void => {
      const next = folderHref(projectId, path)
      setAddress(next)
      window.history.pushState(null, '', next)
    },
    [projectId]
  )
  return { path: folderOfAddress(projectId, address), open }
}

export interface ServerFolder extends Loaded<ServerListing> {
  more: { has: boolean; loading: boolean; failed: boolean; load: () => void }
}

interface Rest {
  of: ServerListing
  entries: readonly ServerEntry[]
  next: number | null
  loading: boolean
  failed: boolean
}

export function useServerFolder(projectId: string, path: string, query: string, reachable: boolean): ServerFolder {
  const nameContains = query.trim() || undefined
  const first = useLoaded(JSON.stringify([projectId, path, nameContains ?? '', reachable]), (signal) => listServerFiles(projectId, { path, nameContains }, signal))
  const [held, setRest] = useState<Rest | null>(null)
  const { data } = first
  const rest = held !== null && held.of === data ? held : null
  const next = rest ? rest.next : (data?.next_offset ?? null)

  const load = (): void => {
    if (!data || next === null || rest?.loading) return
    const before: Rest = rest ?? { of: data, entries: [], next, loading: false, failed: false }
    const settle = (change: Partial<Rest>): void => setRest((now) => (now?.of === data ? { ...now, loading: false, ...change } : now))
    setRest({ ...before, loading: true, failed: false })
    listServerFiles(projectId, { path, nameContains, offset: next }).then(
      (page) => settle({ entries: [...before.entries, ...page.entries], next: page.next_offset ?? null }),
      () => settle({ failed: true })
    )
  }

  return {
    ...first,
    data: data && rest ? { ...data, entries: [...data.entries, ...rest.entries] } : data,
    more: { has: next !== null, loading: rest?.loading ?? false, failed: rest?.failed ?? false, load },
  }
}
